<script setup lang="ts">
/**
 * 文件编辑器外框：加载内容、头部、保存；高度占满父元素
 * - 加载：file/content，超过 600ms 才显示加载圈；Office 直接用文件信息（编辑器自己按地址下载）
 * - 后端返回 preview: true 的走在线预览 iframe（加载完才隐藏加载圈）
 * - 头部（Office、在线预览没有；移动端只留返回和名称）：
 *   - 有未保存修改时名称前显示"[未保存*]"，点开可放弃（重新加载）或保存；Esc、点外面只收起
 *   - 正在看这个文件的成员头像（最多 11 个，再多显示人数），来自 WebSocket path 推送
 *   - 文本横屏时切换 MD / 文本编辑器（改扩展名，保存时一起提交）
 *   - 思维导图：操作提示（横屏）、导出 PNG / PDF
 *   - 可编辑时：文件链接、历史版本（浮层，打开时内容区加遮罩，还原后重新加载）、保存（没修改时禁用）
 *   - 竖屏文本默认只读：编辑 → 没改动时取消 / 有改动时保存，保存后回到只读
 * - 保存：提交内容和读取时的版本号，成功后更新已保存快照；失败保留本地修改，冲突时可选择重新加载
 * - Ctrl / ⌘ + S 保存；编辑器内部的保存快捷键在没有修改时提示"没有任何修改！"
 * - Office 编辑器里的自定义菜单：就绪时让它创建菜单；"文件链接"打开链接弹窗；"历史版本"在它给出的按钮位置弹历史版本浮层
 * - 他人保存了这个文件：确认后重新加载
 * - Electron 子窗口：有未保存修改时关闭窗口要确认
 * - confirmDiscard()：关闭前调用，有未保存修改时确认放弃，返回能不能关
 */
import {computed, onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {ChevronDown, Clock, Link, Sparkles, Undo2, X} from 'lucide-vue-next'
import {registerActiveEditor} from '@/ai/editor-bridge'
import {alertApiError, toastApiError} from '@/api/feedback'
import {onWindowClose} from '@/app/electron-shell'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {electronSend} from '@/platform/electron'
import {isElectron} from '@/platform/env'
import {onSocket} from '@/realtime/socket'
import {dialog} from '@/ui/dialog'
import type DooPopover from '@/ui/DooPopover.vue'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import FileLinkModal from '../FileLinkModal.vue'
import {fileFullName} from '../list'
import {useFileStore, type FileItem} from '../store'
import {fetchContent, isOffice, isVersionConflict, previewUrl, rollbackAiFile, saveContent, type FileContentData} from './content'
import FileBody from './FileBody.vue'
import FileFrame from './FileFrame.vue'
import FileHistory from './FileHistory.vue'

const LOADING_DELAY = 600
const MAX_VIEWERS = 11
const AI_NOTICE_AUTO_HIDE = 10_000

const {file} = defineProps<{
    file: FileItem
}>()

defineSlots<{
    /** 头部最左边（移动端返回按钮） */
    back?(): unknown
}>()

const store = useFileStore()
const user = useUserStore()
const body = useTemplateRef<InstanceType<typeof FileBody>>('body')
const bodyBox = useTemplateRef<HTMLElement>('bodyBox')
const officeHistory = useTemplateRef<InstanceType<typeof DooPopover>>('officeHistory')

const detail = ref<FileContentData | null>(null)
/** 上次加载 / 保存时的内容，用来判断有没有修改 */
const saved = ref('')
const baseVersionId = ref<number>()
const loading = ref(0)
const loadingShown = ref(false)
const saving = ref(false)
const frameLoaded = ref(false)
/** 切换编辑器后的扩展名，保存时一起提交 */
const ext = ref('')
const editing = ref(!windowState.portrait)
const viewers = ref([user.userId])
const unsavedOpen = ref(false)
const historyOpen = ref(false)
const linkOpen = ref(false)
const aiRollingBack = ref(false)
const aiBanner = ref<{
    kind: 'updated' | 'conflict'
    summary: string
    prevVersionId: number
    rollbackConflict?: boolean
} | null>(null)
const mindExports = [
    {label: $L('导出PNG图片'), command: 'png'},
    {label: $L('导出PDF文件'), command: 'pdf'},
]

const office = computed(() => isOffice(file.type))
const current = computed(() => JSON.stringify(detail.value))
const dirty = computed(() => !!detail.value && current.value !== saved.value)
const name = computed(() => fileFullName(ext.value ? {...file, ext: ext.value} : file))
const isPreview = computed(() => detail.value?.preview === true)
/** Office 有自己的工具栏、在线预览不能编辑：只在移动端（有返回按钮）显示返回和名称 */
const fullHeader = computed(() => !office.value && !isPreview.value)
const frameUrl = computed(() => isPreview.value ? previewUrl(detail.value!) : '')
const editable = computed(() => !file.only_view)
/** 竖屏文本点了"编辑"才能改 */
const readonly = computed(() => file.type === 'document' && !editing.value)
const spinning = computed(() => loadingShown.value || (isPreview.value && !frameLoaded.value))

const aiNoticeBottomClass = computed(() => (file.type === 'drawio' || office.value) ? 'bottom-11' : 'bottom-5')

let loadingTimer: ReturnType<typeof setTimeout> | undefined
let aiNoticeTimer: ReturnType<typeof setTimeout> | undefined
let aiNoticeHovered = false
let requestKey = 0

function clearAiNoticeTimer() {
    clearTimeout(aiNoticeTimer)
    aiNoticeTimer = undefined
}

function scheduleAiNoticeAutoHide() {
    clearAiNoticeTimer()
    if (aiBanner.value?.kind !== 'updated' || aiNoticeHovered || aiRollingBack.value) {
        return
    }
    aiNoticeTimer = setTimeout(() => {
        if (aiBanner.value?.kind === 'updated' && !aiNoticeHovered && !aiRollingBack.value) {
            aiBanner.value = null
        }
    }, AI_NOTICE_AUTO_HIDE)
}

function onAiNoticeEnter() {
    aiNoticeHovered = true
    clearAiNoticeTimer()
}

function onAiNoticeLeave() {
    aiNoticeHovered = false
    scheduleAiNoticeAutoHide()
}

watch(aiBanner, value => {
    if (value?.kind === 'updated') {
        scheduleAiNoticeAutoHide()
    } else {
        clearAiNoticeTimer()
    }
})

function setDetail(data: FileContentData, versionId?: number) {
    detail.value = data
    saved.value = current.value
    baseVersionId.value = versionId
    ext.value = ''
}

async function load() {
    const key = ++requestKey
    saving.value = false
    if (office.value) {
        setDetail({...file})
        return
    }
    const before = current.value
    loading.value++
    clearTimeout(loadingTimer)
    loadingTimer = setTimeout(() => loadingShown.value = loading.value > 0, LOADING_DELAY)
    try {
        const {content, versionId} = await fetchContent(file.id)
        // 请求发出后又输入了内容时，不替换本地稿，也不推进它的版本号。
        if (key === requestKey && current.value === before) {
            frameLoaded.value = false
            setDetail(content, versionId)
        }
    } catch (error) {
        if (key === requestKey) {
            alertApiError(error)
        }
    } finally {
        loading.value--
        if (loading.value === 0) {
            clearTimeout(loadingTimer)
            loadingShown.value = false
        }
    }
}

async function save() {
    if (!editable.value || !dirty.value || saving.value || baseVersionId.value === undefined) {
        return
    }
    const key = ++requestKey
    const content = current.value
    const submittedExt = ext.value
    saving.value = true
    try {
        const {size, versionId, msg} = await saveContent(file.id, content, baseVersionId.value)
        if (key !== requestKey) {
            return
        }
        saved.value = content
        baseVersionId.value = versionId
        toast.success(msg)
        store.save({...file, size, ...submittedExt ? {ext: submittedExt} : {}})
        if (!dirty.value) {
            ext.value = ''
            aiBanner.value = null
            editing.value = !windowState.portrait
        }
    } catch (error) {
        if (key !== requestKey) {
            return
        }
        if (isVersionConflict(error)) {
            promptReload(error.message)
        } else {
            alertApiError(error)
        }
    } finally {
        if (key === requestKey) {
            saving.value = false
        }
    }
}

/** 保存快捷键：有修改且不在保存中才保存 */
function requestSave() {
    if (dirty.value) {
        void save()
    } else {
        toast.warning($L('没有任何修改！'))
    }
}

function discard() {
    unsavedOpen.value = false
    aiBanner.value = null
    void load()
}

function promptReload(message: string) {
    const key = requestKey
    const before = current.value
    const unsaved = dirty.value
    void dialog.confirm({
        title: $L('更新提示'),
        content: [message, '', unsaved ? $L('修改的内容尚未保存，确定要放弃修改吗？') : $L('点击【确定】加载最新内容。')].join('<br>'),
        ...unsaved ? {okType: 'danger', okText: $L('重新加载'), cancelText: $L('保留本地')} : {},
        onOk: () => {
            if (key === requestKey && current.value === before && !saving.value) {
                discard()
            }
        },
    })
}

let selfRollbackVersionId = 0

async function undoAiUpdate() {
    const prevId = aiBanner.value?.prevVersionId ?? 0
    if (!prevId || aiRollingBack.value || saving.value) {
        return
    }
    const key = requestKey
    aiRollingBack.value = true
    try {
        const {data, msg} = await rollbackAiFile(file.id, prevId)
        if (key !== requestKey) {
            return
        }
        selfRollbackVersionId = Number(data?.version_id) || 0
        aiBanner.value = null
        toast.success(msg)
        if (dirty.value) {
            promptReload($L('已恢复到历史版本'))
        } else {
            await load()
        }
    } catch (error) {
        toastApiError(error)
    } finally {
        aiRollingBack.value = false
    }
}

function saveFromTip() {
    unsavedOpen.value = false
    void save()
}

/** MD / 文本编辑器切换：改的是扩展名 */
function setTextType(type: 'md' | 'text') {
    if (!detail.value) {
        return
    }
    ext.value = type
    detail.value = {...detail.value, type}
}

function onRestore() {
    historyOpen.value = false
    if (dirty.value) {
        promptReload($L('已恢复到历史版本'))
        return
    }
    detail.value = null
    void load()
}

function confirmDiscard(): Promise<boolean> {
    if (!dirty.value) {
        return Promise.resolve(true)
    }
    return dialog.confirm({
        content: $L('修改的内容尚未保存，确定要放弃修改吗？'),
        okText: $L('放弃'),
        okType: 'danger',
    })
}

watch(() => file.id, () => {
    detail.value = null
    baseVersionId.value = undefined
    historyOpen.value = false
    aiBanner.value = null
    ext.value = ''
    viewers.value = [user.userId]
    void load()
}, {immediate: true})

// Office 编辑器里的自定义菜单（消息来自编辑器 iframe，按钮位置相对内容区）
useEventListener(window, 'message', ({data, source}: MessageEvent) => {
    if (!office.value || data?.source !== 'onlyoffice') {
        return
    }
    switch (data.action) {
        case 'ready':
            (source as Window | null)?.postMessage('createMenu', '*')
            break
        case 'link':
            linkOpen.value = true
            break
        case 'history': {
            if (historyOpen.value) {
                historyOpen.value = false
                return
            }
            const box = bodyBox.value?.getBoundingClientRect()
            const {top, left, width, height} = data.rect as DOMRect
            officeHistory.value?.openAt({x: (box?.left ?? 0) + left, y: (box?.top ?? 0) + top, width, height})
            break
        }
    }
})

useEventListener(document, 'keydown', event => {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.code === 'KeyS' && !event.defaultPrevented) {
        event.preventDefault()
        requestSave()
    }
})

onScopeDispose(onSocket('path', ({data}) => {
    if (data.path === `/single/file/${file.id}`) {
        viewers.value = data.userids
    }
}))

onScopeDispose(registerActiveEditor({
    entityType: 'file',
    entityId: () => file.id,
    fileType: () => file.type,
    getState: () => ({
        readonly: !editable.value || readonly.value || isPreview.value,
        dirty: dirty.value,
        selection: body.value?.getSelection(),
        draft_excerpt: dirty.value && typeof detail.value?.content === 'string' ? detail.value.content : undefined,
        visible_excerpt: body.value?.getVisibleText(),
    }),
    getLiveState: () => office.value ? (body.value?.getLiveState() ?? Promise.resolve(null)) : Promise.resolve(null),
    applyDraft: async ({content, mode, review, reason}) => {
        if (!editable.value || isPreview.value) {
            return {applied: false, dirty: dirty.value}
        }
        if (file.type === 'document' && !editing.value) {
            editing.value = true
        }
        const res = await (body.value?.applyDraft(content, mode, {review, reason}) ?? {applied: false})
        return {...res, dirty: dirty.value}
    },
    execOfficeAction: (cmd, params) => {
        if (!office.value) {
            return Promise.reject(new Error('当前打开的不是 Office 文件'))
        }
        if (!editable.value && cmd !== 'get_state') {
            return Promise.reject(new Error('当前文件为只读模式，无法修改'))
        }
        return body.value?.execOfficeAction(cmd, params) ?? Promise.reject(new Error('Office 编辑器尚未就绪'))
    },
}))

onScopeDispose(onSocket('file', message => {
    if (message.action !== 'content' || Number(message.data.id) !== file.id) {
        return
    }
    if (message.data.version_id && baseVersionId.value !== undefined && message.data.version_id <= baseVersionId.value) {
        return
    }
    const source = message.data.source
    if (source === 'ai') {
        const summary = message.data.summary?.trim() ?? ''
        const prevVersionId = Number(message.data.prev_version_id) || 0
        if (!dirty.value && !saving.value && !office.value) {
            aiBanner.value = {kind: 'updated', summary, prevVersionId}
            void load()
        } else {
            aiBanner.value = {kind: 'conflict', summary, prevVersionId}
        }
        return
    }
    if (source === 'ai_rollback') {
        const vid = Number(message.data.version_id) || 0
        if (vid > 0 && vid === selfRollbackVersionId) {
            selfRollbackVersionId = 0
            return
        }
        if (!dirty.value && !saving.value && !office.value) {
            aiBanner.value = null
            toast.info($L('已恢复到历史版本'))
            void load()
        } else {
            aiBanner.value = {
                kind: 'conflict',
                summary: message.data.summary?.trim() ?? '',
                prevVersionId: 0,
                rollbackConflict: true,
            }
        }
        return
    }
    promptReload([
        $L('团队成员「(*)」更新了内容，', message.nickname),
        $L('更新时间：(*)。', dayjs.unix(message.time).format('YYYY-MM-DD HH:mm:ss')),
    ].join('<br>'))
}))

if (isElectron) {
    onScopeDispose(onWindowClose(() => {
        if (!dirty.value) {
            return false
        }
        void confirmDiscard().then(ok => ok && electronSend('windowDestroy'))
        return true
    }))
}

onScopeDispose(() => {
    requestKey++
    clearTimeout(loadingTimer)
    clearAiNoticeTimer()
})

defineExpose({confirmDiscard, dirty})
</script>

<template>
    <div class="relative flex h-full min-h-0 flex-col">
        <template v-if="detail">
            <header
                v-if="fullHeader || $slots.back"
                class="flex h-14 shrink-0 items-center gap-3 border-b border-separator px-4"
            >
                <slot name="back" />
                <div class="flex min-w-0 flex-1 items-center text-[16px] font-medium text-text">
                    <DooPopover v-if="dirty" v-model:open="unsavedOpen" placement="bottom-start">
                        <span class="mr-1 shrink-0 cursor-pointer whitespace-nowrap text-warning-text">[{{ $L('未保存') }}*]</span>
                        <template #content>
                            <div class="p-3">
                                <p class="text-[14px] text-text">{{ $L('未保存当前修改内容？') }}</p>
                                <div class="mt-3 flex justify-end gap-2">
                                    <DooButton size="small" :disabled="saving" @click="discard">{{ $L('放弃') }}</DooButton>
                                    <DooButton size="small" type="primary" :loading="saving" @click="saveFromTip">{{ $L('保存') }}</DooButton>
                                </div>
                            </div>
                        </template>
                    </DooPopover>
                    <span class="truncate select-text">{{ name }}</span>
                </div>
                <template v-if="fullHeader">
                    <ul v-if="viewers.length > 1" class="flex shrink-0 items-center gap-0.5">
                        <li v-for="id in viewers.slice(0, MAX_VIEWERS)" :key="id" class="-ml-1.5 flex rounded-full ring-2 ring-surface first:ml-0">
                            <UserAvatar :userid="id" :size="28" />
                        </li>
                        <li
                            v-if="viewers.length > MAX_VIEWERS"
                            class="-ml-1.5 flex size-7 items-center justify-center rounded-full bg-fill text-[12px] text-text-2 ring-2 ring-surface"
                            :title="String(viewers.length)"
                        >
                            {{ viewers.length > 999 ? '...' : viewers.length }}
                        </li>
                    </ul>
                    <DooButtonGroup v-if="file.type === 'document' && windowState.landscape" size="small" class="shrink-0">
                        <DooButton :type="detail.type === 'md' ? 'primary' : 'default'" @click="setTextType('md')">{{ $L('MD编辑器') }}</DooButton>
                        <DooButton :type="detail.type !== 'md' ? 'primary' : 'default'" @click="setTextType('text')">{{ $L('文本编辑器') }}</DooButton>
                    </DooButtonGroup>
                    <template v-if="file.type === 'mind'">
                        <span v-if="windowState.landscape" class="min-w-0 shrink truncate text-[13px] text-text-3">{{ $L('选中节点，按enter键添加同级节点，tab键添加子节点') }}</span>
                        <DooDropdown :items="mindExports" @command="type => body?.exportMind(type as 'png' | 'pdf')">
                            <button type="button" class="flex shrink-0 cursor-pointer items-center gap-0.5 text-[14px] text-link">
                                {{ $L('导出') }}<DooIcon :icon="ChevronDown" />
                            </button>
                        </DooDropdown>
                    </template>
                    <template v-if="editable">
                        <div class="flex shrink-0 items-center text-[18px] text-text-2">
                            <button v-tooltip="$L('文件链接')" type="button" class="flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-fill-hover hover:text-text" @click="linkOpen = true">
                                <DooIcon :icon="Link" />
                            </button>
                            <DooPopover v-model:open="historyOpen" placement="bottom-end">
                                <button v-tooltip="historyOpen ? '' : $L('历史版本')" type="button" class="flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-fill-hover hover:text-text">
                                    <DooIcon :icon="Clock" />
                                </button>
                                <template #content>
                                    <FileHistory class="p-3" :file :base-version-id @restore="onRestore" />
                                </template>
                            </DooPopover>
                        </div>
                        <template v-if="windowState.portrait && file.type === 'document'">
                            <DooButton v-if="!editing" size="small" type="primary" @click="editing = true">{{ $L('编辑') }}</DooButton>
                            <DooButton v-else-if="!dirty" size="small" @click="editing = false">{{ $L('取消') }}</DooButton>
                            <DooButton v-else size="small" type="primary" :loading="saving" @click="save">{{ $L('保存') }}</DooButton>
                        </template>
                        <DooButton v-else size="small" type="primary" :disabled="!dirty" :loading="saving" @click="save">{{ $L('保存') }}</DooButton>
                    </template>
                </template>
            </header>
            <div ref="bodyBox" class="relative min-h-0 flex-1 select-text">
                <FileFrame v-if="isPreview" :src="frameUrl" @load="frameLoaded = true" />
                <FileBody v-else ref="body" v-model="detail" :file :readonly @save="requestSave" />
                <div v-if="historyOpen" class="absolute inset-0 z-10" />
                <DooPopover v-if="office" ref="officeHistory" v-model:open="historyOpen" trigger="manual" placement="bottom-end">
                    <template #content>
                        <FileHistory class="p-3" :file @restore="onRestore" />
                    </template>
                </DooPopover>
                <Transition
                    enter-active-class="transition duration-200 ease-out"
                    enter-from-class="translate-y-3 scale-[0.98] opacity-0"
                    enter-to-class="translate-y-0 scale-100 opacity-100"
                    leave-active-class="transition duration-150 ease-in"
                    leave-from-class="translate-y-0 scale-100 opacity-100"
                    leave-to-class="translate-y-2 scale-[0.98] opacity-0"
                >
                    <div
                        v-if="aiBanner"
                        data-ai-file-notice
                        class="absolute left-1/2 z-30 flex max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-2.5 rounded-2xl border bg-surface py-1.5 pr-2 pl-3.5 text-[13px] sm:max-w-[min(640px,calc(100%-160px))]"
                        :class="[
                            aiNoticeBottomClass,
                            aiBanner.kind === 'conflict'
                                ? 'ai-file-notice-conflict border-warning-border text-warning-text'
                                : 'ai-file-notice border-primary-border text-text',
                        ]"
                        @mouseenter="onAiNoticeEnter"
                        @mouseleave="onAiNoticeLeave"
                    >
                        <DooIcon :icon="Sparkles" class="shrink-0" :class="aiBanner.kind === 'conflict' ? 'text-warning-text' : 'text-primary'" />
                        <span class="min-w-0 flex-1 truncate">
                            <template v-if="aiBanner.kind === 'updated'">
                                {{ aiBanner.summary ? $L('AI 已更新此文件：(*)', aiBanner.summary) : $L('AI 已更新此文件') }}
                            </template>
                            <template v-else-if="aiBanner.rollbackConflict">
                                {{ $L('AI 已回滚此文件，但当前有未保存修改') }}
                            </template>
                            <template v-else>
                                {{ $L('AI 已生成新版本，但当前有未保存修改') }}
                            </template>
                        </span>
                        <div class="flex shrink-0 items-center gap-1.5">
                            <template v-if="aiBanner.kind === 'updated'">
                                <button
                                    v-if="editable && aiBanner.prevVersionId > 0"
                                    type="button"
                                    class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-medium text-primary-text transition-colors hover:bg-primary-soft-hover disabled:cursor-default disabled:opacity-60"
                                    :disabled="aiRollingBack"
                                    @click="undoAiUpdate"
                                >
                                    <DooIcon :icon="Undo2" class="text-[13px]" />
                                    <span>{{ $L('撤销') }}</span>
                                </button>
                                <button
                                    type="button"
                                    class="flex size-6 cursor-pointer items-center justify-center rounded-full text-text-3 transition-colors hover:bg-fill-hover hover:text-text"
                                    :aria-label="$L('关闭')"
                                    @click="aiBanner = null"
                                >
                                    <DooIcon :icon="X" />
                                </button>
                            </template>
                            <template v-else>
                                <DooButton size="small" type="primary" :disabled="saving" @click="discard">{{ $L('加载 AI 版本') }}</DooButton>
                                <DooButton size="small" @click="aiBanner = null">{{ $L('保留本地') }}</DooButton>
                            </template>
                        </div>
                    </div>
                </Transition>
            </div>
        </template>
        <div v-if="spinning" class="absolute inset-0 z-20 flex items-center justify-center"><DooSpin /></div>
        <FileLinkModal v-model:open="linkOpen" :file />
    </div>
</template>

<style scoped>
.ai-file-notice {
    box-shadow:
        0 12px 32px color-mix(in srgb, var(--color-primary) 20%, transparent),
        0 4px 16px color-mix(in srgb, var(--color-mask) 35%, transparent);
}

.ai-file-notice-conflict {
    box-shadow:
        0 12px 32px color-mix(in srgb, var(--color-warning) 22%, transparent),
        0 4px 16px color-mix(in srgb, var(--color-mask) 35%, transparent);
}
</style>
