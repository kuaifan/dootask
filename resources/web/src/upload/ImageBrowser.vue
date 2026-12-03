<script setup lang="ts">
/**
 * 图片空间：浏览服务器上传过的图片，点选（再点取消；只能选一张时替换）；按完成才写回 v-model 并发 done，关掉的不改
 * - 传了 crop 时，在图片空间第一层的第一格是「上传」（也可以把图片拖进来），按 crop 裁剪，上传中这一格显示进度；传完即选中（规则同点选），
 *   并打开它所在的目录、滚到它的位置（传了多张时定位最后一张）
 * - 标题即路径（图片空间 › 202611），点上级层级返回；文件夹"..."也是返回上一级
 * - 切换目录时保留旧列表直到新数据回来；超过 300ms 才在正在打开的文件夹 / 层级上转圈、其余变淡；只采用最后一次请求的结果
 * - 一次先显示 100 张，滚到底再显示剩下的
 */
import {computed, nextTick, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {ChevronRight, CircleCheck, LoaderCircle, Plus} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {chooseFiles} from '@/utils/upload'
import {browseImages, type BrowseItem, checkImageFile, type ImageCrop, type ImageValue, serverUrl, uploadImage} from './image'

const {max, crop} = defineProps<{
    max: number
    /** 可以上传，按这个裁剪 */
    crop?: ImageCrop
}>()

const open = defineModel<boolean>('open', {default: false})
const value = defineModel<ImageValue[]>({default: () => []})
/** 窗口里选着的，按完成才写回 value */
const selected = ref<ImageValue[]>([])

const emit = defineEmits<{
    done: []
}>()

interface Crumb {
    title: string
    path: string
}

const PAGE = 100
const SLOW_DELAY = 300

const box = useTemplateRef<HTMLElement>('box')
/** null：第一次打开还没拿到数据 */
const list = shallowRef<BrowseItem[] | null>(null)
const crumbs = ref<Crumb[]>([])
/** 正在打开的文件夹或层级 */
const pending = shallowRef<BrowseItem | Crumb | null>(null)
const slow = ref(false)
let rest: BrowseItem[] = []
let seq = 0
let slowTimer: ReturnType<typeof setTimeout> | undefined
/** 上传进度，null 为没在上传 */
const percent = ref<number | null>(null)
const dragging = ref(false)
/** 只在图片空间第一层能上传 */
const canUpload = computed(() => !!crop && crumbs.value.length === 1)
let dragLeaveTimer: ReturnType<typeof setTimeout> | undefined
/** 第几次打开：上传途中关掉了，传完的不再算进来 */
let session = 0

watch(open, show => {
    session++
    dragging.value = false
    if (show) {
        selected.value = [...value.value]
        const root = [{title: $L('图片空间'), path: ''}]
        list.value = null
        crumbs.value = root
        void load(root, null)
    } else {
        seq++
        clearTimeout(slowTimer)
    }
})

/** 打开 next 的最后一层；focus：加载完滚到这张图片（路径） */
async function load(next: Crumb[], from: BrowseItem | Crumb | null, focus?: string) {
    const current = ++seq
    pending.value = from
    clearTimeout(slowTimer)
    slowTimer = setTimeout(() => slow.value = true, SLOW_DELAY)
    try {
        const {dirs, files} = await browseImages(next.at(-1)!.path)
        if (current !== seq) {
            return
        }
        // 要定位的图片不在第一批里就多显示到它为止
        const shown = Math.max(PAGE, files.findIndex(item => item.path === focus) + 1)
        crumbs.value = next
        list.value = [...dirs, ...files.slice(0, shown)]
        rest = files.slice(shown)
        await nextTick()
        const target = focus ? box.value?.querySelector(`[data-path="${CSS.escape(focus)}"]`) : null
        if (target) {
            target.scrollIntoView({block: 'nearest'})
        } else {
            box.value?.scrollTo({top: 0})
        }
    } catch (error) {
        if (current !== seq) {
            return
        }
        if (list.value === null) {
            open.value = false
        }
        toastApiError(error)
    } finally {
        if (current === seq) {
            clearTimeout(slowTimer)
            slow.value = false
            pending.value = null
        }
    }
}

function backTo(index: number) {
    if (index < crumbs.value.length - 1) {
        void load(crumbs.value.slice(0, index + 1), crumbs.value[index]!)
    }
}

function onScroll() {
    const el = box.value
    if (el && rest.length > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 20) {
        list.value = [...list.value ?? [], ...rest.slice(0, PAGE)]
        rest = rest.slice(PAGE)
    }
}

function done() {
    value.value = selected.value
    emit('done')
    open.value = false
}

async function upload(files: File[]) {
    const room = max === 1 ? 1 : max - selected.value.length
    if (files.length > room) {
        void dialog.warning($L('最多只能选择 (*) 张图片。', max))
    }
    const current = session
    let last: ImageValue | null = null
    for (const file of files.slice(0, Math.max(room, 0))) {
        if (!checkImageFile(file)) {
            continue
        }
        percent.value = 0
        try {
            const image = await uploadImage(file, crop!, progress => percent.value = Math.round(progress))
            if (current !== session) {
                return
            }
            selected.value = max === 1 ? [image] : [...selected.value, image]
            last = image
        } catch (error) {
            void dialog.warning({
                title: $L('上传失败'),
                content: $L('文件 (*) 上传失败 (*)', file.name, error instanceof Error ? error.message : ''),
            })
        } finally {
            percent.value = null
        }
    }
    if (last && current === session) {
        void load(crumbsOf(last.path), null, last.path)
    }
}

/** 图片所在目录的层级：路径是 uploads/user/picture/{会员}/202611/xxx.png，图片空间从 {会员}/ 下开始 */
function crumbsOf(path: string): Crumb[] {
    const parts = path.split('/').slice(0, -1)
    const result: Crumb[] = [crumbs.value[0]!]
    for (let i = 4; i < parts.length; i++) {
        result.push({title: parts[i]!, path: parts.slice(0, i + 1).join('/')})
    }
    return result
}

async function choose() {
    void upload(await chooseFiles({multiple: max > 1, accept: 'image/*'}))
}

function onDragOver(event: DragEvent) {
    if (!canUpload.value || percent.value !== null || !event.dataTransfer?.types.includes('Files')) {
        return
    }
    event.preventDefault()
    clearTimeout(dragLeaveTimer)
    dragging.value = true
}

function onDragLeave() {
    clearTimeout(dragLeaveTimer)
    dragLeaveTimer = setTimeout(() => dragging.value = false, 150)
}

function onDrop(event: DragEvent) {
    if (!dragging.value) {
        return
    }
    event.preventDefault()
    dragging.value = false
    void upload(Array.from(event.dataTransfer?.files ?? []))
}

function isActive(item: BrowseItem) {
    return item.type === 'file' && selected.value.some(image => image.url === item.url || image.path === item.path)
}

function pick(item: BrowseItem) {
    if (item.type === 'dir') {
        void load(item.title === '...' ? crumbs.value.slice(0, -1) : [...crumbs.value, {title: item.title, path: item.path}], item)
        return
    }
    if (isActive(item)) {
        selected.value = selected.value.filter(image => image.url !== item.url && image.path !== item.path)
        return
    }
    if (max > 1 && selected.value.length >= max) {
        void dialog.warning($L('最多只能选择 (*) 张图片。', max))
        return
    }
    const image = {url: item.url, path: item.path, thumb: item.thumb}
    selected.value = max === 1 ? [image] : [...selected.value, image]
}
</script>

<template>
    <DooModal v-model:open="open" :width="710" placement="top">
        <template #header>
            <div class="flex min-w-0 items-center gap-1.5">
                <template v-for="(crumb, index) in crumbs" :key="crumb.path">
                    <DooIcon v-if="index > 0" :icon="ChevronRight" class="shrink-0 text-[16px] text-text-3" />
                    <span
                        v-if="index < crumbs.length - 1"
                        class="shrink-0 cursor-pointer text-text-3 pointer-fine:hover:text-primary"
                        @click="backTo(index)"
                    >{{ crumb.title }}</span>
                    <span v-else class="min-w-0 truncate text-text">{{ crumb.title }}</span>
                    <DooIcon v-if="slow && pending === crumb" :icon="LoaderCircle" class="shrink-0 animate-spin-slow text-[14px]" />
                </template>
            </div>
        </template>
        <!-- 第一次加载：占一排格子的高度 -->
        <div v-if="list === null" class="relative p-2">
            <div class="invisible flex flex-col items-center">
                <div class="size-16" />
                <div class="mt-[5px]">&nbsp;</div>
            </div>
            <div v-if="slow" class="absolute inset-0 flex items-center justify-center text-text-3">{{ $L('加载中...') }}</div>
        </div>
        <div v-else class="relative" @dragover="onDragOver" @dragleave="onDragLeave" @drop="onDrop">
            <div
                ref="box"
                class="grid max-h-[520px] grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-5 overflow-auto p-2"
                :class="{'pointer-events-none': slow}"
                @scroll="onScroll"
            >
                <div
                    v-if="canUpload"
                    class="flex cursor-pointer flex-col items-center text-center"
                    :class="{'pointer-events-none': percent !== null}"
                    @click="choose"
                >
                    <div class="flex size-16 items-center justify-center rounded-md border border-dashed border-border text-[24px] text-text-3 pointer-fine:hover:border-border-hover">
                        <DooIcon :icon="percent === null ? Plus : LoaderCircle" :class="{'animate-spin-slow text-[18px]': percent !== null}" />
                    </div>
                    <div class="mt-[5px] w-16 truncate text-text-2">{{ percent === null ? $L('上传') : `${percent}%` }}</div>
                </div>
                <div v-if="list.length === 0 && !canUpload" class="col-span-full py-10 text-center text-text-3">{{ $L('无内容') }}</div>
                <div
                    v-for="item in list"
                    v-else
                    :key="item.path"
                    :data-path="item.path"
                    class="relative flex cursor-pointer flex-col items-center text-center transition-opacity"
                    :class="{'opacity-40': slow && pending !== item}"
                    @click="pick(item)"
                >
                    <div
                        class="relative size-16 rounded-md bg-cover bg-center bg-no-repeat"
                        :class="{'shadow-[0_0_0_2px_var(--color-primary)]': isActive(item)}"
                        :style="{backgroundImage: `url(${JSON.stringify(serverUrl(item.thumb))})`}"
                    >
                        <DooIcon v-if="isActive(item)" :icon="CircleCheck" class="absolute -top-1.5 -right-1.5 rounded-full bg-surface text-[20px] text-primary shadow-[0_0_0_2px_var(--color-surface)]" />
                        <div v-if="slow && pending === item" class="absolute inset-0 flex items-center justify-center pt-1.5 text-[18px] text-on-accent">
                            <DooIcon :icon="LoaderCircle" class="animate-spin-slow" />
                        </div>
                    </div>
                    <div class="mt-[5px] w-16 truncate" :class="{'text-primary': isActive(item)}">{{ item.title }}</div>
                </div>
            </div>
            <div
                v-if="dragging"
                class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl border-2 border-dashed border-border-hover bg-surface/78 text-[16px] text-text-2"
            >
                {{ $L('松开以上传图片') }}
            </div>
        </div>
        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
            <DooButton type="primary" @click="done">{{ $L('完成') }}</DooButton>
        </template>
    </DooModal>
</template>
