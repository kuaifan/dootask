<script setup lang="ts">
/**
 * 会话输入框（Tiptap 编辑器 + 右下角工具栏：表情、@、#、加号、发送）
 * - 草稿：输入时存草稿，切换会话时先存当前的（含光标位置）再换成新会话的
 * - 发送：内容像 Markdown 时按 md 发送（长按 / 右键发送键可选无声、MD、普通格式）；发出后清空，编辑消息时放回编辑前的内容
 * - 输入为空且支持录音时发送键变麦克风：按住录音，上滑取消、左滑转文字
 * - 回复 / 编辑引用条显示在输入框上方；群聊回复别人时自动 @ 对方
 * - 表情：桌面浮在上方，竖屏铺在下方；输入 1–8 个字时在右上方弹出匹配的表情包
 * - 选中文字时上方浮出格式按钮（App / 触屏不显示）；加号菜单里可全屏输入（同一个编辑器挪进全屏卡片）
 * - 浮在上方的表情、快捷表情（右对齐）、格式按钮（左对齐）、加号菜单、发送键右键菜单（右对齐），底边都贴输入框上沿
 * - 点输入框时清空消息页搜索
 * - App 里打开加号菜单时（AI 助手会话除外）问原生要最近一分钟的照片，有就在菜单顶部显示「可能要发的照片」，点了发出去
 * - 任务还没有会话时（任务详情的输入框，传 task 不传 dialog）：草稿存 t_任务ID，@ 任务成员和全部成员，加号菜单只有图片、文件、全屏，
 *   录音不能左滑转文字；发出的内容由任务详情先建会话再发
 */
import {computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowReactive, shallowRef, useTemplateRef, watch} from 'vue'
import type {Editor, Range} from '@tiptap/core'
import type {SuggestionProps} from '@tiptap/suggestion'
import {
    AtSign, BellOff, ChevronUp, CirclePlus, File as FileIcon, HatGlasses, Hash, Image as ImageIcon, LoaderCircle, Maximize2, Mic,
    Minimize2, Phone, Smile, Sparkles, TextAlignStart, Trash, Video, X,
} from 'lucide-vue-next'
import {useEventListener} from '@vueuse/core'
import {post} from '@/api/client'
import {windowState} from '@/app/window-state'
import {appSend, type AppLatestPhoto} from '@/platform/app'
import {useMicroAppStore} from '@/microapp/store'
import {isApp} from '@/platform/env'
import {latestPhoto} from '@/platform/photo'
import {runCommand} from '@/shell/commands'
import {keyboardSettings} from '@/system/keyboard'
import {dialog as dialogBox} from '@/ui/dialog'
import {useLayer} from '@/ui/layer/stack'
import {createLongPress} from '@/ui/long-press'
import {renderMarkdown} from '@/ui/markdown/render'
import {menuRequest, openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import UserName from '@/user/UserName.vue'
import {$L} from '@/i18n'
import {textToParagraphs} from '@/utils/html'
import {trimEmptyLines, useDraftStore, type DialogQuote, type DraftKey} from '../drafts'
import {messageDesc} from '../message-desc'
import {useMessageStore} from '../messages'
import {clearMessengerSearch} from '../messenger-search'
import {isAiBotDialog} from '../rules'
import {useDialogStore} from '../store'
import type {FillMode} from '../views/context'
import type {Dialog, DialogMessage} from '../types'
import {createChatEditor} from './editor'
import {loadEmojiData, matchQuickStickers, quickKeyword, stickerHtml, type Sticker} from './emoji-data'
import EmojiPanel from './EmojiPanel.vue'
import FormatTools from './FormatTools.vue'
import {toEditorHtml, toMessageHtml} from './format'
import {chatInputHistory} from '@/storage/input-history'
import type {DropdownEntry} from '@/ui/dropdown'
import {DooMarkdown, DooSend, DooSpeechToText, DooVote, DooWordChain} from '../icons'
import {isMarkdownFormat} from './markdown-detect'
import {messageBackground, messageMessages} from './message-ai'
import MentionList from './MentionList.vue'
import {createMentionSource, type MentionGroup, type MentionItem, type MentionTask, type SuggestChar} from './mention-source'
import RecordConvert from './RecordConvert.vue'
import type {SendPayload, SendType} from './send'
import {formatRecordDuration, useRecorder, type RecordResult} from './recorder'

const props = defineProps<{
    /** 会话（ID 与数据）；任务还没有会话时不传，改传 task */
    dialogId?: number
    dialog?: Dialog
    task?: MentionTask
    /** 发送中：发送键显示加载，不能再发 */
    sending?: boolean
    /** 回复列表里的输入框：发出的都是回复这条消息，不存草稿、没有回复 / 编辑引用条 */
    replyTo?: DialogMessage
    /** 放在白底面板上（如窄屏任务详情）：窄屏也用浅灰底，不然和面板融成一片 */
    onSurface?: boolean
}>()

const emit = defineEmits<{
    send: [payload: SendPayload]
    /** 加号菜单的发送图片 / 上传文件 */
    file: [kind: 'image' | 'file']
    /** 加号菜单里可能要发的照片 */
    photo: [photo: AppLatestPhoto]
    pasteFiles: [files: File[]]
    record: [result: RecordResult]
}>()

const MAXLENGTH = 200000
const MENTION_LINE_START_LIMIT = 100
const RECORD_LIMIT = 0.1

/** 各会话离开时的光标位置（页面内有效） */
const cursors = new Map<DraftKey, number>()

const drafts = useDraftStore()
const dialogs = useDialogStore()
const messages = useMessageStore()
const userStore = useUserStore()
const basic = useUserBasicStore()
const microApps = useMicroAppStore()
const touch = useTouch()
const wrapper = useTemplateRef<HTMLElement>('wrapper')
const host = useTemplateRef<HTMLElement>('host')
const fullHost = useTemplateRef<HTMLElement>('fullHost')
const mentionList = useTemplateRef<InstanceType<typeof MentionList>>('mentionList')
const sendButton = useTemplateRef<HTMLElement>('sendButton')

/** 编辑器内容或选区变了就加一，模板里用它刷新依赖编辑器状态的部分 */
const version = ref(0)
const focused = ref(false)
const emojiOpen = ref(false)
const quickStickers = shallowRef<Sticker[]>([])
const quickOpen = ref(false)
const fullscreen = ref(false)
const convertRecord = shallowRef<RecordResult | null>(null)
const pressLimit = reactive({x: false, y: false})
const mention = reactive({
    open: false,
    groups: [] as MentionGroup[],
    loading: false,
})
let mentionProps: SuggestionProps | null = null
let mentionSerial = 0
let pressStart = {x: 0, y: 0}
let pressFocused = false
let pressPointer = ''

const history = chatInputHistory.cursor()
const mentionSource = createMentionSource()
const recorder = useRecorder((result, convert) => {
    if (convert && props.dialog) {
        convertRecord.value = result
    } else {
        emit('record', result)
    }
})

const portrait = computed(() => windowState.portrait)
/** 输入框铺 fill 底（宽屏，或窄屏放在白底面板上） */
const filled = computed(() => !portrait.value || props.onSurface)
const draftKey = computed<DraftKey>(() => props.dialog ? props.dialogId ?? 0 : `t_${props.task?.id ?? 0}`)
const quote = computed(() => props.replyTo || !props.dialogId ? undefined : drafts.quote(props.dialogId))
const aiBot = computed(() => !!props.dialog && isAiBotDialog(props.dialog))
const blank = computed(() => {
    void version.value
    return isBlank()
})
const sendMode = computed<'send' | 'record'>(() => blank.value && recorder.supported.value ? 'record' : 'send')
const recording = computed(() => recorder.state.value !== 'stop')
const selectionTools = computed(() => {
    void version.value
    return focused.value && !fullscreen.value && !isApp && !touch.value && !editor.state.selection.empty
})
const quickMaxWidth = computed(() => `${Math.min(500, wrapper.value?.clientWidth ?? 500)}px`)
const recordTip = computed(() => {
    if (pressLimit.y) {
        return $L('松开取消')
    }
    return pressLimit.x ? $L('转文字') : $L('向上滑动取消')
})

if (!props.replyTo) {
    drafts.flushDraft(draftKey.value)
}

const editor: Editor = createChatEditor({
    content: toEditorHtml(props.replyTo ? '' : drafts.draft(draftKey.value)?.content ?? ''),
    placeholder: () => $L('输入消息...'),
    maxlength: MAXLENGTH,
    editable: true,
    enterSend: () => keyboardSettings.value[isApp ? 'send_button_app' : 'send_button_desktop'] === 'enter',
    enterKeyHint: isApp && keyboardSettings.value.send_button_app === 'enter',
    onSend: () => send(),
    onEscape: () => {
        if (quickOpen.value) {
            quickOpen.value = false
            return true
        }
        if (fullscreen.value) {
            fullscreen.value = false
            return true
        }
        return false
    },
    onHistory: direction => {
        const value = direction === 'up' ? history.up(currentHtml()) : history.down()
        if (value === null) {
            return false
        }
        editor.chain().setContent(toEditorHtml(value), {emitUpdate: false}).focus('end').run()
        version.value++
        saveDraft(currentHtml())
        return true
    },
    onPasteFiles: files => emit('pasteFiles', files),
    suggestion: char => ({
        render: () => ({
            onStart: suggestion => openMention(char as SuggestChar, suggestion),
            onUpdate: suggestion => openMention(char as SuggestChar, suggestion),
            onKeyDown: ({event}) => mention.open && (mentionList.value?.onKeyDown(event) ?? false),
            onExit: closeMention,
        }),
    }),
    onUpdate: () => {
        version.value++
        saveDraft(currentHtml())
        updateQuickStickers()
    },
    onSelectionUpdate: () => version.value++,
    onFocus: () => {
        focused.value = true
        if (portrait.value) {
            emojiOpen.value = false
        }
    },
    onBlur: () => {
        focused.value = false
        version.value++
    },
})

function saveDraft(html: string, immediate = false) {
    if (!props.replyTo) {
        drafts.saveDraft(draftKey.value, html, immediate)
    }
}

/** 没有文字、图片、提及 */
function isBlank(): boolean {
    let blank = true
    editor.state.doc.descendants(node => {
        if (!blank) {
            return false
        }
        if (node.isText ? node.text!.trim() !== '' : node.isLeaf && node.isInline) {
            blank = false
        }
        return true
    })
    return blank
}

/** 当前内容的消息 HTML（空白时为空串） */
function currentHtml(): string {
    return isBlank() ? '' : toMessageHtml(editor.getHTML())
}

function setContent(html: string, cursor?: number) {
    editor.commands.setContent(toEditorHtml(html), {emitUpdate: false})
    const size = editor.state.doc.content.size
    editor.commands.setTextSelection(cursor === undefined ? size : Math.min(cursor, size))
    history.reset()
    version.value++
    updateQuickStickers()
}

function focus() {
    editor.commands.focus()
}

onMounted(() => {
    host.value?.appendChild(editor.view.dom)
    editor.commands.setTextSelection((!props.replyTo && cursors.get(draftKey.value)) || editor.state.doc.content.size)
})

onDeactivated(() => {
    if (!props.replyTo) {
        cursors.set(draftKey.value, editor.state.selection.from)
        drafts.flushDraft(draftKey.value)
    }
})

onActivated(() => {
    if (props.replyTo) {
        return
    }
    drafts.flushDraft(draftKey.value)
    const stored = drafts.draft(draftKey.value)?.content ?? ''
    if (stored !== trimEmptyLines(currentHtml())) {
        setContent(stored)
    }
})

onBeforeUnmount(() => {
    if (!props.replyTo) {
        cursors.set(draftKey.value, editor.state.selection.from)
        drafts.flushDraft(draftKey.value)
    }
    editor.destroy()
})

watch(draftKey, (id, oldId) => {
    cursors.set(oldId, editor.state.selection.from)
    drafts.flushDraft(oldId)
    closeMention()
    emojiOpen.value = false
    quickOpen.value = false
    fullscreen.value = false
    drafts.flushDraft(id)
    setContent(drafts.draft(id)?.content ?? '', cursors.get(id))
})

/* ---------- 发送 ---------- */

function send(type: 'auto' | 'normal' | SendType = 'auto') {
    if (props.sending) {
        return
    }
    const html = currentHtml()
    if (!html) {
        focus()
        return
    }
    quickOpen.value = false
    emojiOpen.value = !portrait.value && emojiOpen.value
    clearMessengerSearch()
    const sendType: SendType = type === 'auto' ? (isMarkdownFormat(html) ? 'md' : '') : type === 'normal' ? '' : type
    chatInputHistory.push(html)
    const content = sendType === 'md' ? editor.getText({blockSeparator: '\n'}) : html
    const current = quote.value
    emit('send', {content, type: sendType, ...(current?.type === 'update' ? {edit: current.content} : {reply: replyTarget()})})
    setContent(current?.type === 'update' ? current.stash ?? '' : '')
    saveDraft(currentHtml(), true)
    if (current) {
        drafts.removeQuote(current.id)
    }
}

/** 发送时回复的消息：回复列表里固定是那条，否则是回复引用 */
function replyTarget(): DialogMessage | undefined {
    const current = quote.value
    return props.replyTo ?? (current?.type === 'reply' ? current.content : undefined)
}

function sendSticker(item: Sticker) {
    emit('send', {content: stickerHtml(item), type: '', reply: props.replyTo})
}

function openSendMenu(target: Element | {x: number, y: number}) {
    if (sendMode.value !== 'send' || props.sending) {
        return
    }
    // 右键：贴输入框上沿、与输入框右对齐；长按：在按住的位置弹出
    const box = target instanceof Element ? wrapper.value ?? target : target
    openMenu({
        target: box,
        placement: box instanceof Element ? 'top-end' : 'top',
        items: [
            {label: $L('无声发送'), icon: BellOff, command: 'silence'},
            {label: $L('MD 格式发送'), icon: DooMarkdown, command: 'md'},
            {label: $L('普通格式发送'), icon: TextAlignStart, command: 'normal'},
        ],
        onSelect: item => send(item.command as 'silence' | 'md' | 'normal'),
    })
}

const sendPress = createLongPress(point => openSendMenu(point))

/** 右键（触屏长按由 sendPress 处理，系统长按菜单不再弹） */
function onSendContextMenu() {
    if (pressPointer !== 'touch' && sendButton.value) {
        openSendMenu(sendButton.value)
    }
}

function onSendDown(event: PointerEvent) {
    pressFocused = editor.isFocused
    pressPointer = event.pointerType
    if (props.sending || event.button !== 0) {
        return
    }
    pressStart = {x: event.clientX, y: event.clientY}
    pressLimit.x = false
    pressLimit.y = false
    if (sendMode.value === 'record') {
        if (recorder.start()) {
            (event.currentTarget as Element).setPointerCapture(event.pointerId)
        }
        return
    }
    sendPress.down(event)
}

function onSendMove(event: PointerEvent) {
    sendPress.cancel(event)
    if (recording.value) {
        pressLimit.x = !!props.dialog && (pressStart.x - event.clientX) / window.innerWidth > RECORD_LIMIT
        pressLimit.y = (pressStart.y - event.clientY) / window.innerHeight > RECORD_LIMIT
    }
}

function onSendUp(event: PointerEvent) {
    sendPress.cancel(event)
    recorder.stop(pressLimit.y, pressLimit.x)
}

function onSendClick() {
    if (sendMode.value === 'send') {
        send()
    }
    if (pressFocused) {
        focus()
    }
}

/* ---------- 引用 ---------- */

/** 回复 / 编辑某条消息；编辑时记下当前输入，结束编辑后放回 */
function setQuote(message: DialogMessage, type: DialogQuote['type']) {
    const current = quote.value
    if (!props.dialogId) {
        return
    }
    const stash = type === 'update'
        ? current?.type === 'update' ? current.stash : currentHtml()
        : undefined
    drafts.saveQuote({id: props.dialogId, type, content: message, stash})
    if (type === 'reply') {
        void autoMention(message.userid)
    }
    focus()
}

/** 群聊回复别人时自动 @ 对方（AI 助手、自己、已 @ 过的跳过） */
async function autoMention(userid: number) {
    if (props.dialog?.type !== 'group' || userid <= 0 || userid === userStore.userId || mentionIds().includes(String(userid))) {
        return
    }
    const user = await basic.load(userid)
    const current = quote.value
    if (user?.nickname && current?.type === 'reply' && current.content.userid === userid && !mentionIds().includes(String(userid))) {
        insertMention(userid, user.nickname)
    }
}

function mentionIds(): string[] {
    const ids: string[] = []
    editor.state.doc.descendants(node => {
        if (node.type.name === 'mention' && node.attrs.mentionSuggestionChar === '@') {
            ids.push(String(node.attrs.id))
        }
    })
    return ids
}

/** 在光标处插入 @某人（头像长按等） */
function insertMention(userid: number, name: string) {
    editor.chain().focus().insertContent([
        {type: 'mention', attrs: {id: String(userid), label: name, mentionSuggestionChar: '@'}},
        {type: 'text', text: ' '},
    ]).run()
}

/** 机器人快捷指令：set 替换全部内容（触屏不聚焦，免得弹键盘），insert 插到光标处 */
function fillText(text: string, mode: FillMode) {
    if (mode === 'insert') {
        editor.chain().focus().insertContent({type: 'text', text}).run()
        return
    }
    editor.commands.setContent(textToParagraphs(text))
    if (touch.value) {
        editor.commands.setTextSelection(editor.state.doc.content.size)
    } else {
        editor.commands.focus('end')
    }
}

function cancelQuote() {
    const current = quote.value
    if (!current) {
        return
    }
    if (current.type === 'update') {
        setContent(current.stash ?? '')
        saveDraft(currentHtml(), true)
    } else {
        removeLoneMention(current.content.userid)
    }
    drafts.removeQuote(current.id)
}

/** 取消回复：自动 @ 的那个人独占一段时删掉；删完没内容了就清空 */
function removeLoneMention(userid: number) {
    const ranges: Range[] = []
    let count = 0
    let image = false
    editor.state.doc.descendants((node, pos, parent) => {
        if (node.type.name === 'image') {
            image = true
        }
        if (node.type.name !== 'mention') {
            return
        }
        count++
        const alone = parent?.content.content.every(child => child === node || (child.isText && !child.text!.trim()))
        if (node.attrs.id === String(userid) && alone) {
            ranges.push({from: pos, to: pos + node.nodeSize})
        }
    })
    const target = ranges[0]
    if (image || count !== 1 || !target) {
        return
    }
    editor.commands.deleteRange(target)
    if (isBlank()) {
        setContent('')
    }
    saveDraft(currentHtml(), true)
}

/* ---------- 提及 ---------- */

function openMention(char: SuggestChar, suggestion: SuggestionProps) {
    mentionProps = suggestion
    if (!mention.open) {
        mention.groups = []
        mention.loading = true
        mention.open = true
    }
    const $from = editor.state.doc.resolve(suggestion.range.from)
    const lineStart = $from.index(0) === 0
        && !$from.parent.textBetween(0, $from.parentOffset).trim()
        && editor.state.doc.textContent.length <= MENTION_LINE_START_LIMIT
    const serial = ++mentionSerial
    void mentionSource.load(char, suggestion.query, {dialog: props.dialog, task: props.task, lineStart}, (groups, loading) => {
        if (serial === mentionSerial && mention.open) {
            mention.groups = groups
            mention.loading = loading
        }
    })
}

function mentionRect(): DOMRect | null {
    return mentionProps?.clientRect?.() ?? null
}

function closeMention() {
    mentionSerial++
    mentionProps = null
    mention.open = false
}

function selectMention(item: MentionItem) {
    const suggestion = mentionProps
    if (!suggestion) {
        return
    }
    if (item.open) {
        editor.chain().focus().insertContentAt(suggestion.range, item.open).run()
    } else if (item.command) {
        editor.chain().focus().insertContentAt(suggestion.range, `${item.command} `).run()
    } else {
        suggestion.command({id: String(item.id), label: item.label})
    }
}

/** 工具栏的 @、#：插入触发字符打开列表，前面不是空白时先补一个空格 */
function insertTrigger(char: '@' | '#') {
    const {$from} = editor.state.selection
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
    editor.chain().focus().insertContent(before && !/\s$/.test(before) ? ` ${char}` : char).run()
}

/* ---------- 表情 ---------- */

function hasImage(): boolean {
    let found = false
    editor.state.doc.descendants(node => {
        found ||= node.type.name === 'image'
        return !found
    })
    return found
}

function updateQuickStickers() {
    const keyword = isBlank() || hasImage() ? '' : quickKeyword(editor.getText())
    quickStickers.value = matchQuickStickers(keyword)
    quickOpen.value = quickStickers.value.length > 0 && !emojiOpen.value
}

const emojiKeyword = computed(() => {
    void version.value
    return quickKeyword(editor.getText())
})

function toggleEmoji() {
    emojiOpen.value = !emojiOpen.value
    if (emojiOpen.value) {
        quickOpen.value = false
        if (portrait.value) {
            editor.commands.blur()
        }
    }
}

/** 竖屏面板常驻；桌面按住 ⌘ / Ctrl 点可以连续选 */
function keepEmojiOpen(event: MouseEvent): boolean {
    return portrait.value || event.metaKey || event.ctrlKey
}

function onEmoji(text: string, event: MouseEvent) {
    if (portrait.value) {
        editor.commands.insertContent(text)
    } else {
        editor.chain().focus().insertContent(text).run()
    }
    if (!keepEmojiOpen(event)) {
        emojiOpen.value = false
    }
}

function onSticker(item: Sticker, event: MouseEvent) {
    sendSticker(item)
    if (item.asset === 'emosearch') {
        setContent('')
        saveDraft('', true)
    }
    if (!keepEmojiOpen(event)) {
        emojiOpen.value = false
    }
}

function onQuickSticker(item: Sticker) {
    sendSticker(item)
    setContent('')
    saveDraft('', true)
    focus()
}

/** 移动表情面板的删除键：有选区删选区，否则删光标前一个字（按字素） */
function deleteBackward() {
    const {selection} = editor.state
    if (!selection.empty) {
        editor.commands.deleteSelection()
        return
    }
    const {$from} = selection
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
    if (!before) {
        editor.commands.joinBackward()
        return
    }
    const segments = [...new Intl.Segmenter().segment(before)]
    const last = segments[segments.length - 1]!.segment
    editor.commands.deleteRange({from: $from.pos - last.length, to: $from.pos})
}

void loadEmojiData().then(updateQuickStickers).catch(() => {})

/* ---------- 加号菜单 ---------- */

type PlusCommand = 'photo' | 'meeting' | 'call' | 'image' | 'file' | 'anon' | 'wordChain' | 'vote' | 'ai' | 'full'

/** 开着（或正要弹出）的加号菜单项，收起后为 null */
let plusItems: DropdownEntry[] | null = null
let plusPhoto: AppLatestPhoto | null = null

/** 菜单还开着时拿到最近的照片：放到菜单顶部 */
function offerLatestPhoto(items: DropdownEntry[]) {
    plusPhoto = null
    if (!isApp || aiBot.value) {
        return
    }
    latestPhoto().then(photo => {
        if (plusItems === items) {
            plusPhoto = photo
            items.unshift({label: $L('可能要发的照片'), image: photo.thumbnail.base64, command: 'photo'})
        }
    }, () => {})
}

function openPlusMenu(event: MouseEvent) {
    const single = props.dialog?.type === 'user' && !props.dialog.bot
    const group = props.dialog?.type === 'group'
    const image = {label: $L('发送图片'), icon: ImageIcon, command: 'image'}
    const file = {label: $L('上传文件'), icon: FileIcon, command: 'file'}
    const items = shallowReactive<DropdownEntry[]>([
        ...aiBot.value
            ? [file]
            : props.replyTo || !props.dialog
                ? [image, file]
                : [
                        ...recorder.supported.value ? [{label: $L('新会议'), icon: Video, command: 'meeting'}] : [],
                        ...single && isApp ? [{label: $L('拨打电话'), icon: Phone, command: 'call'}] : [],
                        image,
                        file,
                        ...single ? [{label: $L('匿名消息'), icon: HatGlasses, command: 'anon'}] : [],
                        ...group
                            ? [
                                    {label: $L('发起接龙'), icon: DooWordChain, command: 'wordChain'},
                                    {label: $L('发起投票'), icon: DooVote, command: 'vote'},
                                ]
                            : [],
                    ],
        ...props.dialog && microApps.assistantVisible ? [{label: $L('AI 生成'), icon: Sparkles, command: 'ai'}] : [],
        {label: $L('全屏输入'), icon: Maximize2, command: 'full'},
    ])
    openMenu({
        target: event.currentTarget as Element,
        anchor: wrapper.value ?? undefined,
        placement: 'top',
        items,
        onSelect: item => runPlus(item.command as PlusCommand),
        onOpenChange: open => {
            if (!open && plusItems === items) {
                plusItems = null
            }
        },
    })
    if (menuRequest.value?.items === items) {
        plusItems = items
        offerLatestPhoto(items)
    }
}

function runPlus(command: PlusCommand) {
    const dialogId = props.dialogId
    switch (command) {
        case 'photo':
            if (plusPhoto) {
                emit('photo', plusPhoto)
            }
            break
        case 'meeting':
            runCommand('meeting.create', {userids: [userStore.userId], dialogId})
            break
        case 'call':
            void callTel()
            break
        case 'image':
        case 'file':
            emit('file', command)
            break
        case 'anon':
            void sendAnon()
            break
        case 'wordChain':
            if (dialogId) {
                runCommand('dialog.wordChain', {dialogId, msgId: 0})
            }
            break
        case 'vote':
            if (dialogId) {
                runCommand('dialog.vote', dialogId)
            }
            break
        case 'ai':
            openMessageAi()
            break
        case 'full':
            fullscreen.value = true
            break
    }
}

/** AI 生成消息：应用时把 Markdown 转成 HTML 放进输入框（替换原内容） */
function openMessageAi() {
    const dialog = props.dialog
    if (!dialog || !props.dialogId) {
        toast.warning($L('当前未选择会话'))
        return
    }
    runCommand('ai.assistant', {
        sessionKey: 'chat-message',
        sessionRef: props.dialogId,
        title: $L('AI 消息助手'),
        placeholder: $L('请简要描述消息的主题、语气或要点，AI 将生成完整消息'),
        onBeforeSend: context => messageMessages(messageBackground(dialog, quote.value?.content, currentHtml()), context),
        onApply: ({rawOutput}) => {
            setContent(renderMarkdown(rawOutput))
            saveDraft(currentHtml())
        },
        onAfterApply: () => {
            if (!touch.value) {
                focus()
            }
        },
    })
}

function callTel() {
    return dialogBox.confirm({
        title: $L('拨打电话'),
        content: $L('是否拨打电话给 (*)？', props.dialog?.name),
        onOk: async () => {
            const {data} = await post<{tel?: string, add?: DialogMessage}>('dialog/tel', {dialog_id: props.dialogId})
            if (data.tel) {
                appSend('callTel', {tel: data.tel})
            }
            if (data.add) {
                messages.save(data.add)
                dialogs.updateLastMsg(data.add)
            }
        },
    })
}

function sendAnon() {
    const userid = props.dialog?.dialog_user?.userid
    return dialogBox.input({
        title: $L('发送匿名消息'),
        placeholder: $L('匿名消息将通过匿名消息（机器人）发送给对方，不会记录你的任何身份信息'),
        multiline: true,
        maxlength: 2000,
        okText: $L('匿名发送'),
        autofocus: true,
        onOk: value => value.trim()
            ? post('dialog/msg/sendanon', {userid, text: value}).then(({msg}) => msg)
            : $L('请输入消息内容'),
    })
}

/* ---------- 全屏输入 ---------- */

const {zIndex: fullZIndex, onEscape: fullEscape} = useLayer(fullscreen, {mask: true, onBack: () => fullscreen.value = false})
// 焦点不在编辑器时（如点过格式按钮）Esc 也收起全屏；编辑器里的 Esc 由 onEscape 处理
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        fullEscape(event)
    }
})

watch(fullscreen, value => void nextTick(() => {
    const target = value ? fullHost.value : host.value
    if (target) {
        target.appendChild(editor.view.dom)
        focus()
    }
}))

/* ---------- 录音转文字 ---------- */

function onConvertText(text: string) {
    convertRecord.value = null
    emit('send', {content: `<p>${text.replace(/[&<>]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[char]!)}</p>`, type: '', reply: props.replyTo})
}

function onConvertVoice() {
    const record = convertRecord.value
    convertRecord.value = null
    if (record) {
        emit('record', record)
    }
}

/* ---------- 其他 ---------- */

const {zIndex: recordZIndex} = useLayer(recording)

function setWaveElement(el: unknown) {
    recorder.waveElement.value = el instanceof HTMLElement ? el : null
}

function onEditorClick() {
    clearMessengerSearch()
    updateQuickStickers()
    if (!editor.isFocused) {
        focus()
    }
}

defineExpose({focus, setQuote, cancelQuote, setContent, insertMention, fillText})
</script>

<template>
    <div class="relative">
        <!-- 快捷表情：贴输入框右上方 -->
        <DooPopover v-model:open="quickOpen" trigger="manual" placement="top-end" :anchor="wrapper ?? undefined" class="absolute top-0 right-0 size-0">
            <span />
            <template #content>
                <ul class="flex min-w-25 overflow-x-auto overflow-y-hidden [scrollbar-width:none]" :style="{maxWidth: quickMaxWidth}" @mousedown.prevent>
                    <li v-for="(item, index) in quickStickers" :key="index" class="flex size-22.5 shrink-0 cursor-pointer items-center justify-center" @click="onQuickSticker(item)">
                        <img :src="item.src" :alt="item.name" :title="item.name" class="size-[72%] object-contain">
                    </li>
                </ul>
            </template>
        </DooPopover>
        <!-- 选中文字的格式按钮：贴输入框左上方 -->
        <DooPopover :open="selectionTools" trigger="manual" placement="top-start" :anchor="wrapper ?? undefined" class="absolute top-0 left-0 size-0">
            <span />
            <template #content>
                <FormatTools :editor="editor" :version="version" class="p-1" />
            </template>
        </DooPopover>

        <div ref="wrapper" class="relative rounded-[10px] py-2" :class="[filled ? 'bg-fill' : 'bg-surface', portrait ? 'px-1.5' : 'px-0.5']">
            <!-- 回复、编辑 -->
            <div v-if="quote" class="relative pr-12 pb-2 pl-6 text-[13px] before:absolute before:top-0 before:bottom-2 before:left-3 before:w-0.75 before:rounded-sm before:bg-primary/70">
                <div class="font-medium text-primary">
                    <template v-if="quote.type === 'update'">{{ $L('编辑消息') }}</template>
                    <UserName v-else :userid="quote.content.userid" />
                </div>
                <div class="line-clamp-2 break-all text-text-2">{{ messageDesc(quote.content) }}</div>
                <button
                    type="button"
                    class="group absolute top-0 right-0 bottom-2 flex w-12 cursor-pointer items-center justify-center text-text-3 hover:text-text"
                    :aria-label="$L('取消')"
                    @mousedown.prevent
                    @click="cancelQuote"
                >
                    <X class="size-5.5 transition-transform duration-300 group-hover:-rotate-90" />
                </button>
            </div>

            <!-- 输入框 + 工具栏占位（内容短时与工具栏同一行，长了工具栏换到下一行） -->
            <div class="flex flex-wrap" :class="{'opacity-0': recorder.state.value === 'ing'}">
                <div
                    ref="host"
                    class="chat-editor max-w-full min-w-[calc(100%-170px)] grow text-text select-text"
                    :class="portrait ? 'text-[16px]' : 'text-[14px]'"
                    @click="onEditorClick"
                />
                <div class="h-7.5 w-[170px]" />
            </div>

            <!-- 工具栏 -->
            <ul class="absolute right-0.5 bottom-2 flex items-center text-text-2" @mousedown.prevent>
                <!-- flex：气泡的触发元素是行内块，按基线排会被撑高，表情键就比其他图标偏上 -->
                <li class="flex">
                    <DooPopover v-if="!portrait" v-model:open="emojiOpen" placement="top" :anchor="wrapper ?? undefined" @update:open="value => value && (quickOpen = false)">
                        <button v-tooltip="{content: $L('表情'), disabled: emojiOpen}" type="button" class="flex size-7.5 cursor-pointer items-center justify-center">
                            <Smile class="size-5.5" />
                        </button>
                        <template #content>
                            <div class="overflow-hidden rounded-[12px]">
                                <EmojiPanel :keyword="emojiKeyword" @emoji="onEmoji" @sticker="onSticker" />
                            </div>
                        </template>
                    </DooPopover>
                    <button v-else type="button" class="flex size-7.5 cursor-pointer items-center justify-center" :class="{'text-primary': emojiOpen}" @click="toggleEmoji">
                        <Smile class="size-5.5" />
                    </button>
                </li>
                <li>
                    <button v-tooltip="$L('选择成员')" type="button" class="flex size-7.5 cursor-pointer items-center justify-center" @click="insertTrigger('@')">
                        <AtSign class="size-5.5" />
                    </button>
                </li>
                <li>
                    <button v-tooltip="$L('选择任务')" type="button" class="flex size-7.5 cursor-pointer items-center justify-center" @click="insertTrigger('#')">
                        <Hash class="size-5.5" />
                    </button>
                </li>
                <li>
                    <button v-tooltip="$L('展开')" type="button" class="flex size-7.5 cursor-pointer items-center justify-center" @click="openPlusMenu">
                        <CirclePlus class="size-5.5" />
                    </button>
                </li>
                <li>
                    <button
                        ref="sendButton"
                        v-tooltip="{content: sendMode === 'record' ? $L('长按录音') : $L('发送'), disabled: recording}"
                        type="button"
                        class="relative z-20 flex h-7.5 w-12 cursor-pointer touch-none items-center justify-center select-none"
                        :aria-label="$L('发送')"
                        @pointerdown="onSendDown"
                        @pointermove="onSendMove"
                        @pointerup="onSendUp"
                        @pointercancel="onSendUp"
                        @click="onSendClick"
                        @contextmenu.prevent="onSendContextMenu"
                    >
                        <span
                            class="absolute top-1/2 left-1/2 size-9 -translate-1/2 rounded-full bg-primary transition-transform"
                            :class="recorder.state.value === 'ing' ? 'scale-250' : recorder.state.value === 'ready' ? 'scale-200 duration-600' : 'scale-100 duration-300'"
                        />
                        <LoaderCircle v-if="sending" class="relative size-5 animate-spin text-on-accent" />
                        <Mic v-else-if="sendMode === 'record'" class="relative size-5 text-on-accent" />
                        <DooSend v-else class="relative size-5 text-on-accent" />
                    </button>
                </li>
            </ul>

            <!-- 录音中：盖住输入框，左边转文字、中间波形，上方垃圾桶 -->
            <div
                class="absolute inset-0 flex items-center rounded-[10px] transition-opacity"
                :class="[recorder.state.value === 'ing' ? 'z-10 opacity-100' : 'pointer-events-none invisible -z-1 opacity-0', filled ? 'bg-surface' : 'bg-fill']"
            >
                <button
                    type="button"
                    class="ml-2 flex size-9 shrink-0 items-center justify-center rounded-full text-on-accent transition-colors"
                    :class="pressLimit.x ? 'bg-info' : 'bg-text-4'"
                    :aria-label="$L('转文字')"
                    @click="recorder.stop(false, true)"
                >
                    <DooSpeechToText class="size-4.5" />
                </button>
                <div class="mr-14 ml-3 flex h-full max-h-11.5 flex-1 flex-col justify-center">
                    <div :ref="setWaveElement" class="w-full flex-1" />
                </div>
                <button
                    type="button"
                    class="absolute right-2 bottom-24 flex w-9 flex-col items-center gap-1 rounded-full py-2.5 text-on-accent transition-colors"
                    :class="pressLimit.y ? 'bg-danger' : 'bg-text-4'"
                    :aria-label="$L('取消')"
                    @click="recorder.stop(true)"
                >
                    <Trash class="size-4.5" />
                    <ChevronUp class="size-3 opacity-50" />
                </button>
            </div>
        </div>

        <!-- 竖屏表情面板：输入框下方 -->
        <EmojiPanel
            v-if="portrait && emojiOpen"
            :keyword="emojiKeyword"
            bottom
            class="-mx-2.5 -mb-2 w-[calc(100%+20px)]!"
            @emoji="onEmoji"
            @sticker="onSticker"
            @delete="deleteBackward"
        />

        <MentionList v-if="mention.open" ref="mentionList" :rect="mentionRect" :groups="mention.groups" :loading="mention.loading" @select="selectMention" @close="closeMention" />

        <!-- 按住录音的浮窗 -->
        <Teleport to="body">
            <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity" leave-active-class="transition-opacity">
                <div
                    v-if="recording"
                    class="fixed top-1/2 left-1/2 flex -translate-1/2 flex-col items-center justify-center rounded-lg px-6.5 py-3.5 shadow-md transition-colors"
                    :class="pressLimit.y ? 'bg-danger text-on-accent' : pressLimit.x ? 'bg-info text-on-accent' : 'bg-surface text-text'"
                    :style="{zIndex: recordZIndex}"
                >
                    <div v-if="recorder.duration.value > 0" class="text-[20px] leading-7.5">{{ formatRecordDuration(recorder.duration.value) }}</div>
                    <div v-else class="flex h-7.5 items-center"><LoaderCircle class="size-6 animate-spin" /></div>
                    <div class="mt-1.5 opacity-60">{{ recordTip }}</div>
                </div>
            </Transition>
        </Teleport>

        <RecordConvert v-if="convertRecord && dialogId" :dialog-id="dialogId" :record="convertRecord" @text="onConvertText" @voice="onConvertVoice" @close="convertRecord = null" />

        <!-- 全屏输入：顶部留一截的底部卡片 -->
        <Teleport to="body">
            <Transition enter-from-class="translate-y-full" leave-to-class="translate-y-full" enter-active-class="transition-transform duration-300" leave-active-class="transition-transform duration-300">
                <div
                    v-if="fullscreen"
                    class="pointer-events-auto fixed inset-x-0 top-[calc(var(--safe-top)+46px)] bottom-0 flex flex-col rounded-t-[18px] bg-surface"
                    :style="{zIndex: fullZIndex}"
                >
                    <button
                        type="button"
                        class="absolute top-2 right-2 z-1 flex size-8.5 cursor-pointer items-center justify-center rounded-full bg-surface text-text-3"
                        :aria-label="$L('收起')"
                        @click="fullscreen = false"
                    >
                        <Minimize2 class="size-4.5" />
                    </button>
                    <div ref="fullHost" class="chat-editor chat-editor-full min-h-0 flex-1 overflow-y-auto px-6 pt-6 text-[16px] text-text" @click="focus" />
                    <FormatTools :editor="editor" :version="version" class="shrink-0 justify-center gap-2 px-4 pt-2 pb-[calc(var(--safe-bottom)+8px)] narrow:gap-1" />
                </div>
            </Transition>
        </Teleport>
    </div>
</template>

<style scoped>
.chat-editor :deep(.ProseMirror) {
    margin: 4px 12px;
    max-height: 200px;
    overflow-y: auto;
    line-height: 22px;
    outline: none;
    word-break: break-word;
    white-space: pre-wrap;
    scrollbar-width: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
}

.chat-editor-full :deep(.ProseMirror) {
    margin: 0;
    max-height: none;
    min-height: 100%;
}

.chat-editor :deep(p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    pointer-events: none;
    color: var(--color-text-4);
}

.chat-editor :deep(img) {
    display: inline-block;
    max-width: 150px;
    max-height: 150px;
    vertical-align: bottom;
}

.chat-editor :deep(.mention) {
    color: var(--color-success-text);
}

.chat-editor :deep(.mention > span) {
    margin: 0 2px;
}

.chat-editor :deep(a) {
    color: var(--color-primary-text);
    text-decoration: underline;
}

.chat-editor :deep(blockquote) {
    padding-left: 10px;
    border-left: 3px solid var(--color-border);
    color: var(--color-text-2);
}

.chat-editor :deep(ol) {
    padding-left: 1.6em;
    list-style: decimal;
}

.chat-editor :deep(ul) {
    padding-left: 1.6em;
    list-style: disc;
}

.chat-editor :deep(ul[data-type="taskList"]) {
    padding-left: 0;
    list-style: none;
}

.chat-editor :deep(li::marker) {
    color: var(--color-info-text);
}

.chat-editor :deep(ul[data-type="taskList"] li) {
    display: flex;
    gap: 6px;
}

.chat-editor :deep(ul[data-type="taskList"] li > label) {
    flex-shrink: 0;
    user-select: none;
}

.chat-editor :deep(ul[data-type="taskList"] li > div) {
    flex: 1;
    min-width: 0;
}

.chat-editor :deep(ul[data-type="taskList"] input[type="checkbox"]) {
    accent-color: var(--color-primary);
}
</style>
