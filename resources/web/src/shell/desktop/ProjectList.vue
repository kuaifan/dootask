<script setup lang="ts">
/**
 * 侧栏项目列表（排序、过滤、分 Tab 由侧栏做好传入）：当前项目高亮
 * - 左侧三角展开「我的 / 全部」完成进度
 * - 鼠标可拖动排序（置顶项目不参与，搜索中、分 Tab 时、App、触屏不能拖），松手保存
 * - 右键 / 长按：置顶、项目讨论
 * - 有搜索词时 600ms 防抖调后端按名称搜索补全本地没有的项目
 */
import {computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {watchDebounced} from '@vueuse/core'
import Sortable from 'sortablejs'
import {Users} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {useOwnerViewStore} from '@/project/owner-view'
import {useProjectStore, type Project} from '@/project/store'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {useCloseMenuOnScroll, type DropdownOption} from '@/ui/dropdown'
import {createLongPress} from '@/ui/long-press'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import {runCommand} from '../commands'

const SEARCH_DELAY = 600
/** 搜索超过这么久才显示转圈 */
const SEARCH_SPINNER_DELAY = 1000

const {projects, keyword} = defineProps<{
    projects: Project[]
    keyword: string
}>()

const emit = defineEmits<{
    /** 正在搜索（显示转圈） */
    searching: [value: boolean]
}>()

const route = useRoute()
const store = useProjectStore()
const ownerView = useOwnerViewStore()
const touch = useTouch()
const list = useTemplateRef<HTMLElement>('list')
const menu = useTemplateRef<InstanceType<typeof DooDropdown>>('menu')

const opened = reactive(new Set<number>())
const searching = ref(false)
const operateId = ref(0)
const operateOpen = ref(false)

const operateItem = computed(() => store.projects.find(({id}) => id === operateId.value))
const sortDisabled = computed(() => isApp || touch.value || !!keyword || ownerView.enabled)

const operateMenu = computed<DropdownOption[]>(() => [
    {label: operateItem.value?.top_at ? $L('取消置顶') : $L('置顶该项目'), command: 'top'},
    {label: $L('项目讨论'), command: 'chat'},
])

function isActive(item: Project): boolean {
    return route.name === 'manage-project' && String(route.params['projectId']) === String(item.id)
}

function toggle(id: number) {
    if (opened.has(id)) {
        opened.delete(id)
    } else {
        opened.add(id)
    }
}

function myRemaining(item: Project): number {
    return (item.task_my_num ?? 0) - (item.task_my_complete ?? 0)
}

/** 菜单从项目条下方弹出（右键位置的横坐标） */
function openMenu(id: number, x: number, element: Element) {
    operateId.value = id
    const {top, height} = element.getBoundingClientRect()
    menu.value?.openAt({x, y: top, height})
}

/** 按下的是不是手指：触屏长按也会发 contextmenu（安卓），交给长按计时处理 */
let pointerType = ''

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    press.down(event)
}

function onContextMenu(item: Project, event: MouseEvent) {
    event.preventDefault()
    if (pointerType !== 'touch') {
        openMenu(item.id, event.clientX, event.currentTarget as Element)
    }
}

const press = createLongPress((point, target) => {
    const id = Number((target as HTMLElement).dataset['id'])
    if (id > 0) {
        openMenu(id, point.x, target)
    }
})

async function onOperate(command: DropdownOption['command']) {
    const item = operateItem.value
    if (!item) {
        return
    }
    if (command === 'chat') {
        if (item.dialog_id) {
            runCommand('dialog.open', item.dialog_id)
        }
        return
    }
    try {
        await store.top(item.id)
        list.value?.querySelector('[data-active]')?.scrollIntoView({block: 'nearest'})
    } catch (error) {
        alertApiError(error)
    }
}

watchDebounced(() => keyword, async value => {
    if (!value) {
        return
    }
    const spinner = setTimeout(() => {
        searching.value = true
        emit('searching', true)
    }, SEARCH_SPINNER_DELAY)
    try {
        await store.load({keys: {name: value}})
    } catch {
        // 搜索补全失败不提示，本地过滤结果照常显示
    } finally {
        clearTimeout(spinner)
        searching.value = false
        emit('searching', false)
    }
}, {debounce: SEARCH_DELAY})

let sortable: Sortable | undefined
/** 拖动开始时元素后面的节点（含 Vue 的占位文本节点），松手后放回原处，顺序交给数据驱动 */
let dragNext: Node | null = null

onMounted(() => {
    sortable = Sortable.create(list.value!, {
        animation: 150,
        draggable: 'li[data-sortable]',
        handle: '[data-drag-handle]',
        disabled: sortDisabled.value,
        onStart: ({item}) => {
            dragNext = item.nextSibling
        },
        onEnd: ({item, from, oldIndex, newIndex}) => {
            const ids = [...from.querySelectorAll<HTMLElement>('li[data-sortable]')].map(el => Number(el.dataset['id']))
            from.insertBefore(item, dragNext)
            dragNext = null
            if (oldIndex === newIndex) {
                return
            }
            store.sort(ids).then(msg => toast.success(msg), alertApiError)
        },
    })
})

watch(sortDisabled, value => sortable?.option('disabled', value))

// 菜单按弹出时的位置摆放，列表一滚动就收起
useCloseMenuOnScroll(() => list.value, () => operateOpen.value, () => menu.value?.close())

onBeforeUnmount(() => sortable?.destroy())
</script>

<template>
    <div class="mx-auto flex w-[80%] flex-1 cursor-default flex-col items-center pt-3">
        <ul ref="list" class="w-full">
            <li
                v-for="item in projects"
                :key="item.id"
                class="mx-auto my-0.5 flex w-full cursor-pointer list-none flex-col border-2 border-transparent"
                :data-id="item.id"
                :data-sortable="item.top_at ? undefined : ''"
                :data-active="isActive(item) ? '' : undefined"
                @click="goForward({name: 'manage-project', params: {projectId: item.id}})"
                @contextmenu="onContextMenu(item, $event)"
                @pointerdown="onPointerDown"
                @pointermove="press.cancel"
                @pointerup="press.cancel"
                @pointercancel="press.cancel"
            >
                <div
                    data-drag-handle
                    class="relative flex items-center justify-between rounded-[4px] pr-2 pl-7"
                    :class="operateOpen && operateId === item.id ? 'bg-fill-pressed' : isActive(item) && 'bg-surface'"
                >
                    <em class="absolute top-1/2 left-0.5 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center" @click.stop="toggle(item.id)">
                        <svg
                            class="size-3 fill-text-3 transition-transform duration-200"
                            :class="opened.has(item.id) && 'rotate-90'"
                            viewBox="0 0 1024 1024"
                            xmlns="http://www.w3.org/2000/svg"
                        ><path d="M366.1824 108.2368L812.032 428.032a102.4 102.4 0 0 1 0 166.5024L366.1824 914.3296a102.4 102.4 0 0 1-162.0992-83.2512V191.488a102.4 102.4 0 0 1 162.0992-83.2512z" /></svg>
                    </em>
                    <div class="h-[38px] min-w-0 flex-1 truncate leading-[38px] text-text">{{ item.name }}</div>
                    <UserAvatar
                        v-if="item.department_readonly && item.personal"
                        v-tooltip.right="$L('个人项目，只读查看')"
                        class="ml-1"
                        :userid="item.userid ?? 0"
                        :size="18"
                    />
                    <span
                        v-else-if="item.department_readonly"
                        v-tooltip.right="$L('负责人视角，只读查看')"
                        class="ml-1 inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-group-department p-[3px] text-on-accent"
                    ><DooIcon :icon="Users" /></span>
                    <svg v-if="item.top_at" class="ml-2 size-3.5 shrink-0 fill-primary" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <path d="M20.7,8.1c-1.5-1.5-4.4-4.4-4.4-4.4c-1.2-1.2-2.5-1.4-3.4-0.7c-0.5,0.4-0.7,0.9-0.8,1.4c-0.1,0.5-0.4,1-0.8,1.3l-0.1,0.1c-2,1.5-4.3,2.8-6.8,3.2C3.9,9.2,3.3,9.5,3,10c-0.6,0.9-0.4,2.1,0.3,2.9l3.4,3.4c0,0,0,0,0,0l-3.1,3.1c-0.3,0.3-0.3,0.8,0,1.1c0.1,0.1,0.3,0.2,0.5,0.2c0.2,0,0.4-0.1,0.5-0.2l3.1-3.1c0,0,0,0,0,0l2.9,2.9c1.3,1.3,2.5,1.5,3.4,0.9c0.4-0.3,0.7-0.7,0.9-1.2c0.6-2.3,1.4-4.6,2.8-6.5l0.5-0.7c0.3-0.4,0.8-0.8,1.3-0.8c0.5-0.1,1.1-0.3,1.4-0.8C21.7,10.2,21.5,8.9,20.7,8.1z" />
                    </svg>
                    <div v-if="myRemaining(item) > 0" class="pl-2 text-[12px]">{{ myRemaining(item) }}</div>
                </div>
                <div v-if="opened.has(item.id)" class="mx-1 my-4 cursor-default pr-2 pl-6" @click.stop>
                    <p class="flex h-9 items-center py-1">
                        <em class="shrink-0 pr-1.5 text-[12px] not-italic">{{ $L('我的') }}:</em>
                        <span class="shrink-0 pr-1.5 text-[12px]">{{ item.task_my_complete ?? 0 }}/{{ item.task_my_num ?? 0 }}</span>
                        <DooProgress class="-mr-[18px]" :percent="item.task_my_percent ?? 0" />
                    </p>
                    <p class="flex h-9 items-center py-1">
                        <em class="shrink-0 pr-1.5 text-[12px] not-italic">{{ $L('全部') }}:</em>
                        <span class="shrink-0 pr-1.5 text-[12px]">{{ item.task_complete ?? 0 }}/{{ item.task_num ?? 0 }}</span>
                        <DooProgress class="-mr-[18px]" :percent="item.task_percent ?? 0" />
                    </p>
                </div>
            </li>
            <li v-if="searching" class="flex items-center justify-center p-1.5"><DooSpin class="m-1.5" /></li>
            <li v-else-if="projects.length === 0" class="px-2 py-[18px] text-center text-text-3">
                {{ keyword ? $L('没有任何与"(*)"相关的结果', keyword) : $L('没有任何项目') }}
            </li>
        </ul>
        <DooDropdown
            ref="menu"
            v-model:open="operateOpen"
            trigger="manual"
            placement="bottom"
            :items="operateMenu"
            @command="onOperate"
        />
    </div>
</template>
