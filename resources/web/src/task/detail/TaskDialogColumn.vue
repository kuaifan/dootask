<script setup lang="ts">
/**
 * 任务详情右侧（竖屏时在下方）：讨论 / 动态 / 流转（系统开启流转后才有）
 * - 横屏有右侧讨论栏时（独立窗口一直有；任务弹窗里已有讨论或展开过才有，见 hasDiscussionColumn）：右侧一整栏，可拖动左边线改宽度（300–900，记在 localStorage；Windows 独立窗口另加系统按钮的宽度，栏顶右边让给它们），动态 / 流转盖在讨论上面
 *   高度不由内容撑开（contain-size，只看最小高度和左侧详情）：第一次发送换成会话窗口那一帧不会把弹窗撑高再缩回
 *   任务已有会话时嵌整个会话窗口（标题栏换成这里的切换栏）；还没有会话时是「暂无讨论」加底部输入框，第一次发送时才创建任务会话，建好后原地换成会话窗口
 *   任务弹窗里点讨论入口栏展开出来时，输入框自动聚焦
 * - 竖屏（窄屏任务页、独立窗口竖着拉窄）：讨论这一栏是最新几条消息的只读预览，发消息走页面底部的讨论栏（进会话页）
 * - 任务弹窗还没有右栏：讨论这一栏是讨论入口栏，点按展开右栏
 * - 不是右栏时拖文件进讨论这一栏发送（没有会话时先创建，竖屏发完进会话页）
 * - 右栏讨论的 ▾ 选消息类型（全部 / 标注 / 事项 / 图片 / 文件 / 链接），会话里有这类消息才列出
 * - sendFiles(files)：添加附件（附件就是发到任务会话里的文件）
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {createReusableTemplate} from '@vueuse/core'
import {ChevronDown, ChevronRight, LoaderCircle, MessagesSquare, RotateCw} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import DialogWindow from '@/dialog/DialogWindow.vue'
import {useDraftStore} from '@/dialog/drafts'
import ChatInput from '@/dialog/input/ChatInput.vue'
import FileConfirm from '@/dialog/input/FileConfirm.vue'
import type {RecordResult} from '@/dialog/input/recorder'
import type {SendPayload} from '@/dialog/input/send'
import {useSendingStore} from '@/dialog/sending'
import {useDialogStore} from '@/dialog/store'
import type {MessageType} from '@/dialog/message-rows'
import type {Dialog} from '@/dialog/types'
import {$L} from '@/i18n'
import type {AppLatestPhoto} from '@/platform/app'
import ProjectLog from '@/project/ProjectLog.vue'
import {runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import {dialog as uiDialog} from '@/ui/dialog'
import {openMenu} from '@/ui/menu'
import {hasFolder} from '@/utils/upload'
import {ensureTaskDialog} from '../actions'
import type {Task} from '../types'
import {hasDiscussionColumn, hasDiscussionEntry, useDiscussionWidth} from './discussion'
import TaskDiscussBar from './TaskDiscussBar.vue'
import TaskDiscussion from './TaskDiscussion.vue'
import TaskHandoff from './TaskHandoff.vue'

export type TaskNav = 'dialog' | 'log' | 'handoff'

const {task, readonly = false, sticky = false, modal = false} = defineProps<{
    task: Task
    readonly?: boolean
    /** 窄屏任务页里切换栏滚动时吸顶 */
    sticky?: boolean
    /** 在任务弹窗里：右栏切换栏右边让出弹窗的关闭键；还没有讨论、没展开过时没有右栏 */
    modal?: boolean
}>()

const nav = defineModel<TaskNav>('nav', {default: 'dialog'})

const emit = defineEmits<{
    /** 子任务动态里点「关联子任务」 */
    subtask: [id: number]
}>()

const MSG_TYPES: Array<{value: MessageType, label: string, flag?: keyof Dialog}> = [
    {value: '', label: '全部'},
    {value: 'tag', label: '标注', flag: 'has_tag'},
    {value: 'todo', label: '事项', flag: 'has_todo'},
    {value: 'image', label: '图片', flag: 'has_image'},
    {value: 'file', label: '文件', flag: 'has_file'},
    {value: 'link', label: '链接', flag: 'has_link'},
]

const system = useSystemStore()
const dialogStore = useDialogStore()
const sending = useSendingStore()
const drafts = useDraftStore()
const log = useTemplateRef<InstanceType<typeof ProjectLog>>('log')
const handoff = useTemplateRef<InstanceType<typeof TaskHandoff>>('handoff')
const input = useTemplateRef<InstanceType<typeof ChatInput>>('input')

const handoffEnabled = computed(() => system.settings.project_task_handoff === 'open')
/** 横屏：右侧一整栏 */
const embedded = computed(() => hasDiscussionColumn(task, modal))
const dialogData = computed(() => task.dialog_id ? dialogStore.find(task.dialog_id) : undefined)
/** 这个任务刚建好会话（原地从「暂无讨论」换过来）：会话窗口直接挂载消息列表，不先空两帧 */
const dialogCreated = ref(false)
watch(() => [task.id, task.dialog_id] as const, ([id, dialogId], [oldId, oldDialogId]) => {
    dialogCreated.value = id === oldId && !oldDialogId && !!dialogId
})

// 点讨论入口栏展开出右栏：聚焦输入框
watch(() => [task.id, embedded.value] as const, ([id, value], [oldId, oldValue]) => {
    if (id === oldId && value && !oldValue && !task.dialog_id) {
        void nextTick(() => input.value?.focus())
    }
})

watch(handoffEnabled, enabled => {
    if (!enabled && nav.value === 'handoff') {
        nav.value = 'dialog'
    }
})

// —— 宽度 ——
const width = useDiscussionWidth()
const minHeight = computed(() => Math.min(1100, windowState.height) - (windowState.height > 900 ? 200 : 70) - 48)

// —— 消息类型 ——
const msgType = ref<MessageType>('')
watch(() => task.id, () => (msgType.value = ''))
const msgTypes = computed(() => MSG_TYPES.filter(item => !item.flag || dialogData.value?.[item.flag]))
const msgTypeLabel = computed(() => msgType.value ? $L(MSG_TYPES.find(item => item.value === msgType.value)?.label ?? '') : '')

function chooseMsgType(event: MouseEvent) {
    openMenu({
        target: event.currentTarget as Element,
        items: msgTypes.value.map(item => ({label: $L(item.label), command: item.value, checked: item.value === msgType.value})),
        onSelect: item => {
            msgType.value = item.command as MessageType
            nav.value = 'dialog'
        },
    })
}

// —— 动态 / 流转刷新 ——
const logLoading = ref(false)
const handoffLoading = ref(false)
const refreshing = computed(() => nav.value === 'log' ? logLoading.value : handoffLoading.value)

function refresh() {
    if (nav.value === 'log') {
        void log.value?.reload()
    } else if (nav.value === 'handoff') {
        void handoff.value?.reload()
    }
}

// —— 没有会话时发送 ——
const opening = ref(0)

/** 确保任务有会话，返回会话 ID */
const ensureDialog = () => ensureTaskDialog(task)

async function withDialog(send: (dialogId: number) => unknown) {
    opening.value++
    try {
        const dialogId = await ensureDialog()
        send(dialogId)
        if (windowState.portrait) {
            runCommand('dialog.open', dialogId)
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        opening.value--
    }
}

function onSend({content, type}: SendPayload) {
    void withDialog(dialogId => {
        sending.sendText(dialogId, content, type)
        drafts.saveDraft(`t_${task.id}`, '', true)
    })
}

function onRecord(record: RecordResult) {
    void withDialog(dialogId => sending.sendRecord(dialogId, record))
}

// —— 文件 ——
const fileConfirm = ref({open: false, files: [] as File[]})

function sendFiles(files: File[]) {
    if (files.length > 0) {
        fileConfirm.value = {open: true, files}
    }
}

function onFilesConfirmed(files: File[]) {
    void withDialog(dialogId => files.forEach(file => void sending.sendFile(dialogId, file)))
}

function onPhoto(photo: AppLatestPhoto) {
    void withDialog(dialogId => sending.sendPhoto(dialogId, photo))
}

async function onPickFiles(kind: 'image' | 'file') {
    const {chooseFiles} = await import('@/utils/upload')
    sendFiles(await chooseFiles({multiple: true, accept: kind === 'image' ? 'image/*' : ''}))
}

const dragging = ref(false)
let dragTimer: ReturnType<typeof setTimeout> | undefined

function onDragOver(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) {
        return
    }
    event.preventDefault()
    clearTimeout(dragTimer)
    dragging.value = true
}

function onDragLeave() {
    clearTimeout(dragTimer)
    dragTimer = setTimeout(() => (dragging.value = false), 150)
}

function onDrop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) {
        return
    }
    event.preventDefault()
    dragging.value = false
    if (hasFolder(event.dataTransfer)) {
        void uiDialog.warning($L('暂不支持拖拽文件夹。'))
        return
    }
    sendFiles(Array.from(event.dataTransfer.files))
}

const mentionTask = computed(() => ({
    id: task.id,
    projectId: task.project_id,
    userids: (task.task_user ?? []).map(item => item.userid),
}))

const [DefineTabs, ReuseTabs] = createReusableTemplate()
const [DefineDropMask, ReuseDropMask] = createReusableTemplate()

defineExpose({sendFiles})
</script>

<template>
    <div
        class="relative flex flex-col"
        :class="embedded ? ['ml-[18px] min-w-[220px] max-w-[900px] shrink-0 border-l border-separator contain-size', !modal && 'pb-4'] : sticky ? 'pb-5' : 'mt-3'"
        :style="embedded ? {width: `calc(${width}px + var(--titlebar-right))`, minHeight: `${minHeight}px`} : undefined"
    >
        <!-- 没有会话时拖文件进来发送 -->
        <DefineDropMask>
            <div
                v-if="dragging"
                class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl border-2 border-dashed border-border-hover bg-surface/78 text-[18px] text-text-2"
            >
                {{ $L('拖动到这里发送') }}
            </div>
        </DefineDropMask>
        <!-- 横屏整栏的切换栏：分割线和左边线隔开一截（同左栏的分割线）；弹窗里右边让出关闭键，隐藏了系统标题栏的独立窗口里让出系统按钮、空白处拖动窗口 -->
        <DefineTabs>
            <div class="titlebar-drag ml-[18px] flex h-[42px] shrink-0 items-center gap-2 border-b border-separator pb-2.5 text-text-2" :class="modal ? 'pr-8' : 'pr-[max(2px,var(--titlebar-right))]'">
                <DooIcon :icon="MessagesSquare" class="mr-1 text-[18px]" />
                <div class="flex min-w-0 flex-1 items-center gap-7 font-medium">
                    <span class="flex cursor-pointer items-center" :class="{'text-[18px] font-semibold text-text': nav === 'dialog'}" @click="nav = 'dialog'">
                        {{ $L('讨论') }}
                        <span v-if="msgTypes.length > 1" class="ml-1 flex items-center text-[14px] font-normal text-text-3" @click.stop="chooseMsgType">
                            <DooIcon :icon="ChevronDown" />
                            <em v-if="msgTypeLabel" class="not-italic">{{ msgTypeLabel }}</em>
                        </span>
                    </span>
                    <span class="cursor-pointer" :class="{'text-[18px] font-semibold text-text': nav === 'log'}" @click="nav = 'log'">{{ $L('动态') }}</span>
                    <span v-if="handoffEnabled" class="cursor-pointer" :class="{'text-[18px] font-semibold text-text': nav === 'handoff'}" @click="nav = 'handoff'">{{ $L('流转') }}</span>
                </div>
                <span v-if="nav !== 'dialog'" class="flex cursor-pointer items-center text-[18px] text-text-3 hover:text-text-2" @click="refresh">
                    <DooIcon :icon="refreshing ? LoaderCircle : RotateCw" :class="{'animate-spin': refreshing}" />
                </span>
            </div>
        </DefineTabs>

        <DooResizeLine v-if="embedded" v-model="width" :min="300" :max="900" reverse class="absolute inset-y-0 -left-px z-10 w-0.5" />

        <!-- 横屏整栏 -->
        <template v-if="embedded">
            <DialogWindow v-if="task.dialog_id" v-model:type="msgType" :dialog-id="task.dialog_id" flush :instant="dialogCreated" class="min-h-0 flex-1 bg-transparent">
                <template #header>
                    <ReuseTabs />
                </template>
            </DialogWindow>
            <div v-else class="relative flex min-h-0 flex-1 flex-col" @dragover="onDragOver" @dragleave="onDragLeave" @drop="onDrop">
                <ReuseTabs />
                <div class="flex min-h-0 flex-1 items-center justify-center text-text-3">{{ $L('暂无讨论') }}</div>
                <!-- 底色和圆角由输入框自己画 -->
                <div class="shrink-0 pl-6">
                    <ChatInput
                        v-if="!readonly"
                        ref="input"
                        :task="mentionTask"
                        on-surface
                        :sending="opening > 0"
                        @send="onSend"
                        @record="onRecord"
                        @file="onPickFiles"
                        @photo="onPhoto"
                        @paste-files="sendFiles"
                    />
                </div>
                <ReuseDropMask />
            </div>
            <!-- 盖住会话（z 高过输入框里浮起的语音键） -->
            <div v-if="nav !== 'dialog'" class="absolute inset-x-0 top-[42px] bottom-0 z-30 ml-2.5 overflow-y-auto bg-surface p-2">
                <ProjectLog v-if="nav === 'log'" ref="log" :task-id="task.id" :spinner="false" @loading="logLoading = $event" @subtask="emit('subtask', $event.id)" />
                <TaskHandoff v-else ref="handoff" :task :spinner="false" @loading="handoffLoading = $event" />
            </div>
        </template>

        <template v-else>
            <div
                class="ml-[5px] flex flex-wrap items-center gap-2 border-b border-separator pb-2.5 text-text-2"
                :class="sticky ? 'sticky top-0 z-1 min-h-[58px] bg-surface pt-3.5 pr-1' : 'min-h-[42px]'"
            >
                <DooIcon :icon="MessagesSquare" class="mr-1 text-[18px]" />
                <div class="flex min-w-0 flex-1 items-center gap-6 font-medium">
                    <span class="flex cursor-pointer items-center" :class="{'text-[16px] font-semibold text-text': nav === 'dialog'}" @click="nav = 'dialog'">
                        {{ $L('讨论') }}
                    </span>
                    <span class="cursor-pointer" :class="{'text-[16px] font-semibold text-text': nav === 'log'}" @click="nav = 'log'">{{ $L('动态') }}</span>
                    <span v-if="handoffEnabled" class="cursor-pointer" :class="{'text-[16px] font-semibold text-text': nav === 'handoff'}" @click="nav = 'handoff'">{{ $L('流转') }}</span>
                    <span v-if="nav !== 'dialog'" class="flex cursor-pointer items-center text-[16px] text-text-3 hover:text-text-2" @click="refresh">
                        <DooIcon :icon="refreshing ? LoaderCircle : RotateCw" :class="{'animate-spin': refreshing}" />
                    </span>
                </div>
                <span
                    v-if="nav === 'handoff' && handoff?.canAssign"
                    class="flex cursor-pointer items-center text-text-3 hover:text-text-2"
                    @click="handoff?.openAssign()"
                >
                    <DooIcon v-if="handoff?.optionsLoading" :icon="LoaderCircle" class="mr-1 animate-spin" />
                    {{ $L('指派') }}
                    <DooIcon :icon="ChevronRight" />
                </span>
            </div>
            <ProjectLog v-if="nav === 'log'" ref="log" :task-id="task.id" :spinner="false" @loading="logLoading = $event" @subtask="emit('subtask', $event.id)" />
            <TaskHandoff v-else-if="nav === 'handoff'" ref="handoff" :task :assign-button="false" :spinner="false" @loading="handoffLoading = $event" />
            <div v-else-if="windowState.portrait || hasDiscussionEntry(task)" class="relative" @dragover="onDragOver" @dragleave="onDragLeave" @drop="onDrop">
                <TaskDiscussion v-if="windowState.portrait" :task />
                <TaskDiscussBar v-else :task inline class="mt-[22px] ml-[5px]" />
                <ReuseDropMask />
            </div>
        </template>
        <FileConfirm v-model:open="fileConfirm.open" :files="fileConfirm.files" @send="onFilesConfirmed" />
    </div>
</template>
