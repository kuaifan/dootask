<script setup lang="ts">
/**
 * 会话窗口（消息页右侧、会话弹窗、移动端会话页共用）
 * - 挂载期间登记为正在看的会话；打开时记下（消息回收用）并告诉服务端，关闭时只留最新消息、更新草稿标签
 * - 导航栏见 views/DialogHeader.vue（header 插槽可整个换掉，如任务详情的讨论 / 动态 / 流转）；下面是置顶消息栏（看全部消息时）、待办横条（筛选待办时，"我有 N 条未完成"）
 *   搜索中、键盘高于 120 时置顶栏和待办横条都收起
 * - 消息列表较重，等打开动画开始两帧后再挂载，之前留空（instant 时直接挂载，如任务讨论栏第一次发送后原地换成会话窗口）；locateMsg 变化时（打开会话带了消息）定位过去
 * - 点"N 条回复"在右侧抽屉打开回复列表，底部输入框发出的都是回复那条消息（不存草稿；文件、语音同样）；切换会话时关掉
 * - 消息菜单的回复、编辑，撤回占位的重新编辑，右键 / 长按头像 @ 对方，都交给输入框（输入框换成禁言提示时没有这几项）；回复列表里没有
 * - 切换会话时回到全部消息
 * - 底部输入框见 input/ChatInput.vue，发送见 sending.ts：发出后切回全部消息并回到底部；编辑完定位到那条消息
 *   多选消息时收起输入框，换成消息列表底部的转发条
 *   禁言（dialog_mute=close 且不是管理员）、只读的 AI 员工单聊、对方账号停用时输入框换成提示
 * - 输入框上方是机器人的快捷消息（没有回复 / 编辑引用、键盘不高时）；AI 机器人单聊另有：选模型和权限（按钮显示「模型 · 权限」，点开是「模型 | 权限」弹窗，见 ai-bot.ts）、
 *   开启新会话（建好后重新拉消息）、历史会话（views/AiSessionDrawer.vue）；签到机器人在 App 里有定位签到（地图选点后发位置，见 checkin/map-picker.ts）
 * - 文件拖进窗口显示"拖动到这里发送"，放下后和加号菜单、粘贴的文件一样先确认再发送；不支持文件夹
 * - 导航栏的群组设置、修改资料、提示词、转让群主、举报投诉见 manage/DialogManage.vue
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {titleBarHidden} from '@/app/title-bar'
import {$L} from '@/i18n'
import {pickCheckinPlace} from '@/checkin/map-picker'
import type {AppLatestPhoto} from '@/platform/app'
import {keyboard} from '@/platform/keyboard'
import {windowState} from '@/app/window-state'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {runCommand} from '@/shell/commands'
import {dialog as dialogBox} from '@/ui/dialog'
import {useTouch} from '@/ui/viewport'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import DooPopover from '@/ui/DooPopover.vue'
import {chooseFiles, hasFolder} from '@/utils/upload'
import {isAiMode, type ModePicker} from '@/ai/ai-mode'
import type {ModelPicker} from '@/ai/models'
import ModelModeLabel from '@/ai/ModelModeLabel.vue'
import ModelModePanel from '@/ai/ModelModePanel.vue'
import {aiModelGroups, aiModelLabel, selectAiMode, selectAiModel} from './ai-bot'
import {useOtherSessionUnread} from './ai-session-unread'
import {inputBlockText} from './input-block'
import {editorContent} from './message-actions'
import type {MessageType} from './message-rows'
import type {DialogTodo} from './messages'
import type {DialogMessage} from './types'
import ChatInput from './input/ChatInput.vue'
import FileConfirm from './input/FileConfirm.vue'
import type {RecordResult} from './input/recorder'
import type {SendPayload} from './input/send'
import DialogManage from './manage/DialogManage.vue'
import AiSessionDrawer from './views/AiSessionDrawer.vue'
import DialogHeader from './views/DialogHeader.vue'
import MessageList from './views/MessageList.vue'
import TodoDrawer from './views/TodoDrawer.vue'
import TopMessageBar from './views/TopMessageBar.vue'
import type {FillMode} from './views/context'
import {useDraftStore} from './drafts'
import {messageDesc} from './message-desc'
import {checkinPoint, quickMsgHtml, quickMsgs, type QuickMsg} from './quick-msgs'
import {useMessageStore} from './messages'
import {reportDialogOpen} from './open'
import {useSendingStore} from './sending'
import {isAiBotDialog} from './rules'
import {useDialogStore} from './store'
import {useViewingDialog, viewingDialogIds} from './viewing'

const {dialogId, back = false, closable = false, single = false, maximized = false, draggable = false, flush = false, instant = false, locateMsg} = defineProps<{
    dialogId: number
    /** 左侧返回键（移动端会话页） */
    back?: boolean
    /** 右侧关闭键（会话弹窗 / 浮窗） */
    closable?: boolean
    /** 会话独立窗口（横屏内容/输入区统一 16px 留白，更多菜单显示最近会话切换） */
    single?: boolean
    /** 是否处于全屏 / 最大化状态（会话浮窗） */
    maximized?: boolean
    /** 标题栏空白处可拖动、双击最大化（会话浮窗） */
    draggable?: boolean
    /** 横屏时底部输入框贴住右下角（嵌在任务详情右侧时，弹窗本身已有边距） */
    flush?: boolean
    /** 不等打开动画、直接挂载消息列表（不留空两帧） */
    instant?: boolean
    /** 打开时要定位的消息；seq 变了即使同一条也重新定位 */
    locateMsg?: {id: number, seq: number}
}>()

const type = defineModel<MessageType>('type', {default: ''})

const emit = defineEmits<{
    back: []
    close: []
    toggleMaximize: []
    dragStart: [event: PointerEvent]
}>()

const KEYBOARD_COMPACT = 120

const dialogs = useDialogStore()
const messages = useMessageStore()
const drafts = useDraftStore()
const sending = useSendingStore()
const user = useUserStore()
const userBasic = useUserBasicStore()
const list = useTemplateRef<InstanceType<typeof MessageList>>('list')
const input = useTemplateRef<InstanceType<typeof ChatInput>>('input')
const replyList = useTemplateRef<InstanceType<typeof MessageList>>('replyList')
const manage = useTemplateRef<InstanceType<typeof DialogManage>>('manage')

const dialog = computed(() => dialogs.find(dialogId))
const searching = ref(false)
const compact = computed(() => keyboard.show && keyboard.height > KEYBOARD_COMPACT)

/** 我在这个会话里没完成的待办（新的在前） */
const myTodos = computed(() => {
    if (!dialog.value?.todo_num) {
        return []
    }
    return messages.todos.filter(item => !item.done_at && item.dialog_id === dialogId).sort((a, b) => b.id - a.id)
})

const topMessage = computed(() => {
    const id = dialog.value?.top_msg_id
    return id ? messages.tops.find(item => item.id === id) : undefined
})
const topShow = computed(() => !!topMessage.value && !compact.value && !searching.value && type.value === '')
const todoStripShow = computed(() => type.value === 'todo' && myTodos.value.length > 0 && !compact.value && !searching.value)

/** 输入框换成的提示：AI 员工只读、禁言、对方账号停用 */
const muteText = computed(() => dialog.value ? inputBlockText(dialog.value, user.isAdmin) : '')

const quickItems = computed(() => quickMsgs(dialog.value))
const quickShow = computed(() => quickItems.value.length > 0 && !compact.value && !drafts.quote(dialogId))
const aiBot = computed(() => !!dialog.value && isAiBotDialog(dialog.value))
const sessionsOpen = ref(false)
/** 正在打开的分段以外还有未读：历史会话快捷项上显示红点 */
const sessionUnread = useOtherSessionUnread(dialog, aiBot)

/** 模型快捷项（只在 AI 机器人单聊里当选择器用） */
const modelQuick = computed(() => aiBot.value ? quickItems.value.find(item => item.key === '~ai-model-select') : undefined)
const modelOpen = ref(false)
const quickModels = computed<ModelPicker>(() => {
    const config = modelQuick.value?.config
    const groups = aiModelGroups(config)
    return {
        groups,
        selectedId: config?.model ?? '',
        selected: groups.flatMap(group => group.options).find(option => option.id === config?.model) ?? null,
        loading: false,
        select: id => void selectAiModel(dialogId, id).catch(alertApiError),
    }
})
const quickMode = computed<ModePicker | undefined>(() => {
    const config = modelQuick.value?.config
    if (!isAiMode(config?.mode)) {
        return undefined
    }
    return {
        current: config.mode,
        options: (config.modes ?? []).filter(isAiMode),
        select: mode => void selectAiMode(dialogId, mode).catch(alertApiError),
    }
})

async function createSession() {
    try {
        const {data} = await post<{id: number}>('dialog/session/create', {dialog_id: dialogId}, {spinner: 300})
        switchSession(data.id)
    } catch (error) {
        alertApiError(error)
    }
}

/** 切换了 AI 会话：回到全部消息，记下当前分段（消息列表随之重新拉最新一页） */
function switchSession(sessionId: number) {
    type.value = ''
    dialogs.save({id: dialogId, session_id: sessionId})
}

function sendQuick(item: QuickMsg) {
    if (item.key === 'meeting-create') {
        runCommand('meeting.create', {userids: [user.userId]})
    } else if (item.key === 'meeting-join') {
        runCommand('meeting.join')
    } else if (item.key === '~ai-session-create') {
        void createSession()
    } else if (item.key === '~ai-session-history') {
        sessionsOpen.value = true
    } else if (item.key === 'locat-checkin') {
        void checkin(item.config)
    } else if (item.key.startsWith('~')) {
        void dialogBox.warning($L('当前客户端不支持该指令'))
    } else {
        sending.sendText(dialogId, quickMsgHtml(item), '')
        afterSend()
    }
}

async function checkin(config: QuickMsg['config']) {
    const point = checkinPoint(config)
    if (!point) {
        return
    }
    const place = await pickCheckinPlace(point)
    sending.sendLocation(dialogId, point.type, place)
    afterSend()
}

/** 正在回复的消息（发语音、文件时带上，发完清掉引用） */
function takeReply(): DialogMessage | undefined {
    const quote = drafts.quote(dialogId)
    if (quote?.type !== 'reply') {
        return undefined
    }
    input.value?.cancelQuote()
    return quote.content
}

/** 发出后回到底部；主输入框发的还切回全部消息 */
function afterSend(inReplies = false) {
    if (inReplies) {
        void nextTick(() => replyList.value?.scrollToBottom())
        return
    }
    type.value = ''
    void nextTick(() => list.value?.scrollToBottom())
}

async function onSend({content, type: sendType, reply, edit}: SendPayload, inReplies = false) {
    if (edit) {
        await sending.editText(dialogId, edit.id, content, sendType).then(() => locate(edit.id), () => {})
        return
    }
    sending.sendText(dialogId, content, sendType, reply)
    afterSend(inReplies)
}

// —— 消息菜单交给输入框的操作 ——
const touch = useTouch()

function onReply(message: DialogMessage) {
    input.value?.setQuote(message, 'reply')
}

function onEdit(message: DialogMessage) {
    input.value?.setQuote(message, 'update')
    input.value?.setContent(editorContent(message))
}

function onReEdit(message: DialogMessage) {
    input.value?.cancelQuote()
    input.value?.setContent(editorContent(message))
    if (!touch.value) {
        input.value?.focus()
    }
}

async function onMention(userid: number) {
    const user = await userBasic.load(userid)
    if (user?.nickname) {
        input.value?.insertMention(userid, user.nickname)
    }
}

function onFill(text: string, mode: FillMode) {
    input.value?.fillText(text, mode)
}

function onRecord(record: RecordResult, inReplies = false) {
    void sending.sendRecord(dialogId, record, inReplies ? replyMessage.value : takeReply())
    afterSend(inReplies)
}

function onPhoto(photo: AppLatestPhoto, inReplies = false) {
    sending.sendPhoto(dialogId, photo, inReplies ? replyMessage.value : takeReply())
    afterSend(inReplies)
}

// —— 文件 ——
const fileConfirm = ref({open: false, files: [] as File[], inReplies: false})

function confirmFiles(files: File[], inReplies = false) {
    if (files.length > 0) {
        fileConfirm.value = {open: true, files, inReplies}
    }
}

async function pickFiles(kind: 'image' | 'file', inReplies = false) {
    confirmFiles(await chooseFiles({multiple: true, accept: kind === 'image' ? 'image/*' : ''}), inReplies)
}

function sendFiles(files: File[]) {
    const {inReplies} = fileConfirm.value
    const reply = inReplies ? replyMessage.value : takeReply()
    files.forEach(file => void sending.sendFile(dialogId, file, reply))
    afterSend(inReplies)
}

const dragging = ref(false)
let dragLeaveTimer: ReturnType<typeof setTimeout> | undefined

function onDragOver(event: DragEvent) {
    // 页面里拖动元素（如排序）不算
    if (!event.dataTransfer?.types.includes('Files')) {
        return
    }
    event.preventDefault()
    clearTimeout(dragLeaveTimer)
    dragging.value = true
}

function onDragLeave() {
    // 在子元素间移动会先 leave 再 over，稍等一下再收起
    clearTimeout(dragLeaveTimer)
    dragLeaveTimer = setTimeout(() => dragging.value = false, 150)
}

function onDrop(event: DragEvent) {
    if (!dragging.value) {
        return
    }
    event.preventDefault()
    clearTimeout(dragLeaveTimer)
    dragging.value = false
    if (hasFolder(event.dataTransfer)) {
        void dialogBox.warning($L('暂不支持拖拽文件夹。'))
        return
    }
    confirmFiles([...event.dataTransfer?.files ?? []])
}

const ready = ref(instant)
const replies = ref({open: false, msgId: 0})
const replyMessage = computed(() => replies.value.msgId ? messages.find(replies.value.msgId) : undefined)
const todoOpen = ref(false)
const todoItem = shallowRef<DialogTodo | null>(null)

function openReplies(message: DialogMessage) {
    replies.value = {open: true, msgId: message.id}
}

function openTodo(item: DialogTodo) {
    todoItem.value = item
    todoOpen.value = true
}

function locate(msgId: number): Promise<boolean> {
    return list.value?.locate(msgId) ?? Promise.resolve(false)
}

onMounted(() => requestAnimationFrame(() => requestAnimationFrame(() => ready.value = true)))

useViewingDialog(() => dialogId)

watch(() => dialogId, (id, oldId) => {
    if (oldId) {
        replies.value.open = false
        sessionsOpen.value = false
        if (!viewingDialogIds.value.includes(oldId)) {
            messages.leave(oldId)
        }
        drafts.tagDraft(oldId)
        type.value = ''
    }
    if (id > 0) {
        messages.enter(id)
        reportDialogOpen(id)
    }
}, {immediate: true})

watch([() => ready.value, () => locateMsg?.id, () => locateMsg?.seq], ([isReady, id]) => {
    if (isReady && id) {
        void locate(id)
    }
}, {flush: 'post'})

onBeforeUnmount(() => {
    clearTimeout(dragLeaveTimer)
    // 卸载时本组件仍在 viewingDialogIds 中，超过 1 个说明还有别处（如消息页）正在看同一会话
    if (viewingDialogIds.value.filter(id => id === dialogId).length <= 1) {
        messages.leave(dialogId)
    }
    drafts.tagDraft(dialogId)
})
</script>

<template>
    <!-- 底色：窄屏会话页是灰底（同旧版）；宽屏与左侧会话列表同为 canvas（浅色白、深色同页面底色） -->
    <div class="relative flex min-h-0 flex-col" :class="windowState.portrait ? 'bg-bg' : 'bg-canvas'" @dragover="onDragOver" @dragleave="onDragLeave" @drop="onDrop">
        <slot name="header" :dialog="dialog" :loading="list?.loading ?? false">
            <DialogHeader
                v-if="dialog"
                v-model:type="type"
                v-model:searching="searching"
                :dialog="dialog"
                :back="back"
                :closable="closable"
                :single="single"
                :maximized="maximized"
                :draggable="draggable"
                :loading="list?.loading"
                :todo-count="myTodos.length"
                :divider="!todoStripShow"
                @back="emit('back')"
                @close="emit('close')"
                @toggle-maximize="emit('toggleMaximize')"
                @drag-start="emit('dragStart', $event)"
                @locate="locate"
                @manage="manage?.run($event)"
            />
            <div
                v-else
                class="shrink-0"
                :class="[windowState.portrait ? 'h-[52px]' : closable ? 'h-[56px]' : 'h-[68px] border-b border-separator', draggable && !maximized && 'cursor-move']"
                @pointerdown="draggable && !maximized && emit('dragStart', $event)"
            />
        </slot>
        <TopMessageBar v-if="topShow && topMessage" :message="topMessage" :top-userid="dialog?.top_userid ?? 0" :locate="locate" :compact="closable" />
        <div
            v-if="todoStripShow"
            class="flex shrink-0 items-center gap-2 pb-2 text-[14px]"
            :class="[closable ? 'px-3' : 'px-4', titleBarHidden ? 'pt-0' : 'pt-0.5', {'border-b border-separator': !windowState.portrait}]"
        >
            <div class="shrink-0 font-medium text-text">{{ $L('我有(*)条未完成', myTodos.length) }}</div>
            <ul class="flex flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <li v-for="item in myTodos" :key="item.id" class="shrink-0">
                    <button type="button" class="block max-w-[180px] cursor-pointer truncate rounded-[13px] bg-warning-soft px-3 text-[13px] leading-[26px] text-warning-text" @click="openTodo(item)">
                        {{ messageDesc(item.msg_data) }}
                    </button>
                </li>
            </ul>
        </div>
        <MessageList
            v-if="ready"
            ref="list"
            v-model:type="type"
            :dialog-id="dialogId"
            :flush
            :compact="closable ? 'compact' : single ? 'medium' : undefined"
            class="flex-1"
            v-bind="muteText ? {} : {onReply, onEdit, onReEdit, onMention, onFill}"
            @replies="openReplies"
        />
        <div v-else class="min-h-0 flex-1" />
        <div v-if="dialog && !list?.selecting" class="shrink-0" :class="windowState.portrait ? 'bg-bg px-2.5 py-2' : flush ? 'pl-6' : closable ? 'px-3 pb-3' : single ? 'px-4 pb-4' : 'px-6 pb-4'">
            <ul v-if="quickShow" class="flex items-center gap-2 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <li v-for="item in quickItems" :key="item.key" class="shrink-0">
                    <DooPopover v-if="item === modelQuick" v-model:open="modelOpen" placement="top-start">
                        <button type="button" class="flex max-w-60 cursor-pointer items-center gap-1 rounded-[13px] bg-fill-button px-3 text-[13px] leading-[26px] text-text">
                            <ModelModeLabel :model="aiModelLabel(item.label, item.config)" :mode="quickMode?.current" />
                        </button>
                        <template #content>
                            <ModelModePanel :models="quickModels" :mode="quickMode" :name="dialog.name ?? ''" @done="modelOpen = false" />
                        </template>
                    </DooPopover>
                    <button v-else type="button" class="relative block max-w-[174px] cursor-pointer rounded-[13px] bg-fill-button px-3 text-[13px] leading-[26px] text-text" @click="sendQuick(item)">
                        <span class="block truncate">{{ item.label }}</span>
                        <span v-if="item.key === '~ai-session-history' && sessionUnread" class="absolute top-0 right-0.5 size-1.5 rounded-full bg-danger" :aria-label="$L('未读')" />
                    </button>
                </li>
            </ul>
            <div v-if="muteText" class="rounded-[10px] bg-fill px-3 py-2 text-center text-text-3">{{ muteText }}</div>
            <ChatInput
                v-else
                ref="input"
                :dialog-id="dialogId"
                :dialog="dialog"
                @send="onSend"
                @file="pickFiles"
                @photo="onPhoto"
                @paste-files="confirmFiles"
                @record="onRecord"
            />
        </div>
        <DooDrawer v-model:open="replies.open" :size="500">
            <template #title>{{ $L('回复消息') }}</template>
            <div class="flex h-full flex-col">
                <MessageList ref="replyList" :dialog-id="dialogId" :msg-id="replies.msgId" compact="medium" class="min-h-0 flex-1" />
                <div v-if="dialog && replyMessage && !replyList?.selecting" class="shrink-0" :class="windowState.portrait ? 'bg-bg px-2.5 py-2' : 'px-4 pb-4'">
                    <div v-if="muteText" class="rounded-[10px] bg-fill px-3 py-2 text-center text-text-3">{{ muteText }}</div>
                    <ChatInput
                        v-else
                        :key="replyMessage.id"
                        :dialog-id="dialogId"
                        :dialog="dialog"
                        :reply-to="replyMessage"
                        @send="onSend($event, true)"
                        @file="pickFiles($event, true)"
                        @photo="onPhoto($event, true)"
                        @paste-files="confirmFiles($event, true)"
                        @record="onRecord($event, true)"
                    />
                </div>
            </div>
        </DooDrawer>
        <TodoDrawer v-model:open="todoOpen" :todo="todoItem" :locate="locate" />
        <FileConfirm v-model:open="fileConfirm.open" :files="fileConfirm.files" @send="sendFiles" />
        <DialogManage v-if="dialog" ref="manage" :dialog="dialog" />
        <AiSessionDrawer v-if="aiBot" v-model:open="sessionsOpen" :dialog-id="dialogId" :name="dialog?.name ?? ''" @switched="switchSession" />
        <div v-if="dragging" class="absolute inset-0 z-3 flex items-center justify-center bg-surface/78" @click="dragging = false">
            <div class="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-border-hover" />
            <div class="p-3 text-[18px] text-text-2">{{ $L('拖动到这里发送') }}</div>
        </div>
    </div>
</template>
