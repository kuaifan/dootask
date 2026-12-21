<script setup lang="ts">
/**
 * 消息菜单：气泡右键 / 长按打开，摆在气泡上方（放不下翻到下方），横向对齐按下的位置；窄屏（< 500）居中
 * - 发送中 / 失败的消息只有"取消发送"
 * - 操作格：回复、编辑（宿主有输入框时）、转文字、翻译、复制系列（按到图片：复制图片（客户端）、下载图片；
 *   按到链接：复制链接；有文字：复制、选择复制）、转发、多选、撤回（自己的）、查看 / 下载（文件）、标注、收藏、新任务（文本）、设待办、置顶、
 *   完整对话（筛选中）；AI 员工私聊分段的最后一轮（我发起、已结束）：回复上"重新生成"，问题上"编辑问题"（改完重新回答）
 * - 收藏状态打开菜单时去查（查到前显示"收藏"）；取消待办、取消置顶先确认
 * - 表情条：最近用过的 3 个 + 常用表情，右端"更多"打开完整 emoji 面板
 * - 气泡超出列表可见区时只按可见部分摆放；滚动时跟着移动，滚动中没有选中文字就关掉；
 *   App 键盘收起引起的滚动不关（300ms 后按新位置摆放）；拖文件进来时关掉
 * - 点任意操作先关菜单再执行；触屏上关菜单时清掉长按选中的文字
 */
import {computed, nextTick, ref, shallowRef, useTemplateRef, watch, type Component} from 'vue'
import {useEventListener, useThrottleFn} from '@vueuse/core'
import {
    CirclePlus, ClipboardCheck, Copy, Download, Eye, Forward, Languages, Link, ListPlus, MessagesSquare, PencilLine, Pin, PinOff, RotateCw, Star, Tag, TextCursorInput, Undo2,
} from 'lucide-vue-next'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {copyText} from '@/app/copy'
import {checkFavorite, toggleFavorite} from '@/app/favorite'
import {$L} from '@/i18n'
import {keyboard} from '@/platform/keyboard'
import {isLocalHost} from '@/platform/location'
import {runCommand} from '@/shell/commands'
import type DooPopover from '@/ui/DooPopover.vue'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {useUserStore} from '@/user/store'
import {lastAiTurn, questionText} from '../ai-run'
import {DooCopyImage, DooLocate, DooSpeechToText} from '../icons'
import EmojiPanel from '../input/EmojiPanel.vue'
import {
    canCopyImage, canEdit, canTranslate, canVoice2Text, copyImage, downloadImage, hasCopyText, isMarkdown, normalizeCopiedText, renderedText, toggleEmoji, toggleTag, voice2text, withdrawMessage,
} from '../message-actions'
import {dialogImages, downloadMessageFile, viewMessageFile} from '../message-file'
import {isSelectable} from '../message-rows'
import {messageTaskContent} from '../message-task'
import {quickEmojis} from '../recent-emojis'
import {isAiBotDialog} from '../rules'
import {useSendingStore} from '../sending'
import {useDialogStore} from '../store'
import {originalImage} from '@/media/preview'
import {submitTodo} from '../todo'
import {toggleTop} from '../top'
import {useTranslationStore} from '../translation'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'
import TextSelectDrawer from './TextSelectDrawer.vue'
import TodoSettingModal from './TodoSettingModal.vue'

const {bounds = null, replyable = false, editable = false, fullContext = false} = defineProps<{
    /** 列表可见区（气泡超出的部分不算） */
    bounds?: HTMLElement | null
    replyable?: boolean
    editable?: boolean
    /** 筛选中：显示"完整对话"（回到全部消息并定位） */
    fullContext?: boolean
}>()

/** 菜单开着的消息，0 为关闭 */
const messageId = defineModel<number>('messageId', {default: 0})

const emit = defineEmits<{
    reply: [message: DialogMessage]
    edit: [message: DialogMessage]
    forward: [message: DialogMessage]
    select: [message: DialogMessage]
    locate: [id: number]
}>()

interface MenuItem {
    label: string
    icon: Component
    /** 图标填充（已收藏的星） */
    fill?: boolean
    run: () => void
}

const NARROW_WIDTH = 500
const SCROLL_CLOSE_THROTTLE = 100
const KEYBOARD_SETTLE = 300

const context = useMessageListContext()
const user = useUserStore()
const dialogStore = useDialogStore()
const sending = useSendingStore()
const translation = useTranslationStore()
const touch = useTouch()
const popover = useTemplateRef<InstanceType<typeof DooPopover>>('popover')

const current = shallowRef<DialogMessage | null>(null)
const copies = shallowRef<MenuItem[]>([])
let bubble: HTMLElement | null = null
/** 打开菜单时气泡内已划选的文字（点「复制」时优先复制选中片段） */
let selectedText = ''
/** 右键位置（相对气泡左上角，滚动时跟着气泡走）；长按时只用 x */
const point = {x: 0, y: 0}
/** 鼠标右键：弹在右键位置；长按：摆在气泡上方 / 下方 */
const atPoint = ref(false)
/** 键盘收起中：这段时间的滚动不关菜单 */
let keyboardSettling = 0

const open = computed({
    get: () => messageId.value > 0,
    set: value => !value && close(),
})

const emojiOpen = ref(false)
const emojiMessage = shallowRef<DialogMessage | null>(null)
const textSelect = ref({open: false, text: '', source: ''})
const todoOpen = ref(false)
const todoMessage = shallowRef<DialogMessage | null>(null)
/** 已收藏的消息（打开菜单时查） */
const favorited = ref(new Set<number>())

const emojis = quickEmojis

const items = computed<MenuItem[]>(() => {
    const message = current.value
    if (!message?.created_at) {
        return []
    }
    const list: MenuItem[] = []
    const add = (show: boolean, label: string, icon: Component, run: () => void, fill = false) => show && list.push({label, icon, run, fill})
    add(replyable && context.msgId === 0, $L('回复'), MessagesSquare, () => emit('reply', message))
    add(editable && canEdit(message, user.userId), $L('编辑'), PencilLine, () => emit('edit', message))
    const turn = aiTurn()
    add(turn?.reply.id === message.id, $L('重新生成'), RotateCw, () => void regenerate(message.id).catch(alertApiError))
    if (turn?.ask?.id === message.id && message.type === 'text') {
        const reply = turn.reply.id
        add(true, $L('编辑问题'), PencilLine, () => void editQuestion(message, reply))
    }
    add(canVoice2Text(message), $L('转文字'), DooSpeechToText, () => voice2text(message))
    add(canTranslate(message), $L('翻译'), Languages, () => void translation.translate(message.id))
    list.push(...copies.value)
    const selectable = isSelectable(message)
    add(selectable, $L('转发'), Forward, () => emit('forward', message))
    add(selectable, $L('多选'), ClipboardCheck, () => emit('select', message))
    add(message.userid === user.userId, $L('撤回'), Undo2, () => withdrawMessage(message))
    add(message.type === 'file', $L('查看'), Eye, () => viewMessageFile(message, () => dialogImages(context.messages)))
    add(message.type === 'file', $L('下载'), Download, () => downloadMessageFile(message))
    add(true, message.tag ? $L('取消标注') : $L('标注'), Tag, () => toggleTag(message))
    const star = favorited.value.has(message.id)
    add(true, star ? $L('取消收藏') : $L('收藏'), Star, () => void favorite(message), star)
    add(message.type === 'text', $L('新任务'), ListPlus, () => runCommand('task.add', {content: messageTaskContent(message)}))
    add(true, message.todo ? $L('取消待办') : $L('设待办'), ClipboardCheck, () => todo(message))
    const topped = dialogStore.find(message.dialog_id)?.top_msg_id === message.id
    add(true, topped ? $L('取消置顶') : $L('置顶'), topped ? PinOff : Pin, () => top(message, topped))
    add(fullContext, $L('完整对话'), DooLocate, () => emit('locate', message.id))
    return list
})

/** AI 员工私聊分段的最后一轮（看全部消息时；筛选、回复列表里不算） */
function aiTurn() {
    const chat = context.dialog
    if (!chat || !isAiBotDialog(chat) || context.msgId !== 0 || fullContext) {
        return null
    }
    return lastAiTurn(context.messages, user.userId)
}

function regenerate(replyId: number, text?: string) {
    return post('employee/regenerate', {msg_id: replyId, ...text === undefined ? {} : {text}})
}

/** 编辑问题：改完重新回答（图片保留） */
async function editQuestion(message: DialogMessage, replyId: number) {
    await dialog.input({
        title: $L('编辑问题'),
        value: questionText(message),
        multiline: true,
        autofocus: true,
        onOk: value => {
            const text = value.trim()
            if (!text) {
                return $L('请输入内容')
            }
            return regenerate(replyId, text)
        },
    })
}

/** 按到的图片、链接和消息文字对应的复制项 */
function copyItems(message: DialogMessage, target: Element): MenuItem[] {
    const list: MenuItem[] = []
    if (target instanceof HTMLImageElement) {
        const src = originalImage(target.currentSrc)
        if (canCopyImage()) {
            list.push({label: $L('复制图片'), icon: DooCopyImage, run: () => copyImage(src)})
        }
        if (message.type !== 'file' && !isLocalHost(src)) {
            list.push({label: $L('下载图片'), icon: Download, run: () => downloadImage(src)})
        }
    } else {
        const href = target.closest('a')?.href
        if (href) {
            list.push({label: $L('复制链接'), icon: Link, run: () => void copyText(href)})
        }
    }
    if (hasCopyText(message)) {
        list.push(
            {label: list.length > 0 ? $L('复制文本') : $L('复制'), icon: Copy, run: () => copyMessageText(message, false)},
            {label: $L('选择复制'), icon: TextCursorInput, run: () => copyMessageText(message, true)},
        )
    }
    return list
}

async function favorite(message: DialogMessage) {
    const state = await toggleFavorite('message', message.id)
    if (state !== null) {
        setFavorited(message.id, state)
    }
}

function setFavorited(id: number, state: boolean) {
    const next = new Set(favorited.value)
    if (state) {
        next.add(id)
    } else {
        next.delete(id)
    }
    favorited.value = next
}

function todo(message: DialogMessage) {
    if (!message.todo) {
        todoMessage.value = message
        todoOpen.value = true
        return
    }
    void dialog.confirm({
        content: $L('你确定取消待办吗？'),
        okType: 'danger',
        onOk: () => submitTodo({msg_id: message.id, type: 'user', userids: []}),
    })
}

function top(message: DialogMessage, topped: boolean) {
    if (topped) {
        void dialog.confirm({
            content: $L('你确定取消置顶吗？'),
            onOk: () => toggleTop(message),
        })
    } else {
        toggleTop(message).catch(alertApiError)
    }
}

function bubbleSelectedText(element: HTMLElement): string {
    const selection = document.getSelection()
    if (!selection || selection.isCollapsed) {
        return ''
    }
    const text = selection.toString()
    return text && element.contains(selection.anchorNode) && element.contains(selection.focusNode) ? text : ''
}

function copyMessageText(message: DialogMessage, select: boolean) {
    if (!select && selectedText) {
        void copyText(normalizeCopiedText(selectedText, isMarkdown(message)))
        return
    }
    const text = renderedText(bubble?.querySelector<HTMLElement>('[data-message-text]') ?? null, message)
    if (text === null) {
        toast.warning($L('不可复制的内容'))
    } else if (select) {
        textSelect.value = {open: true, text, source: isMarkdown(message) ? String(message.msg?.text ?? '') : ''}
    } else {
        void copyText(text)
    }
}

/** 按气泡当前位置摆放；气泡已不在页面上（滚出渲染区）时关掉；贴屏幕边时由气泡框自己翻转、挪回 */
function place() {
    if (!current.value || !bubble?.isConnected) {
        close()
        return
    }
    const rect = bubble.getBoundingClientRect()
    if (atPoint.value) {
        popover.value?.openAt({x: rect.left + point.x, y: rect.top + point.y})
        return
    }
    const box = bounds?.getBoundingClientRect()
    const top = box ? Math.max(rect.top, box.top) : rect.top
    const bottom = box ? Math.min(rect.bottom, box.bottom) : rect.bottom
    let x = rect.left + point.x
    if (window.innerWidth < NARROW_WIDTH) {
        x = current.value.created_at ? window.innerWidth / 2 : rect.left + rect.width / 2
    }
    popover.value?.openAt({x, y: top, width: 0, height: Math.max(0, bottom - top)})
}

function show(message: DialogMessage, element: HTMLElement, at: {x: number, y: number}, target: Element, byPointer: boolean) {
    current.value = message
    selectedText = bubbleSelectedText(element)
    copies.value = message.created_at ? copyItems(message, target) : []
    bubble = element
    const rect = element.getBoundingClientRect()
    point.x = at.x - rect.left
    point.y = at.y - rect.top
    atPoint.value = byPointer && window.innerWidth >= NARROW_WIDTH
    messageId.value = message.id
    place()
    if (message.created_at) {
        void checkFavorite('message', message.id).then(state => setFavorited(message.id, state))
    }
}

function close() {
    if (messageId.value === 0) {
        return
    }
    messageId.value = 0
    // 长按会顺带选中文字；输入框里的光标不动
    if (touch.value && !document.activeElement?.closest('[contenteditable="true"]')) {
        document.getSelection()?.removeAllRanges()
    }
}

function run(action: () => void) {
    close()
    void nextTick(action)
}

function cancelSend() {
    const message = current.value
    run(() => {
        if (!message) {
            return
        }
        void dialog.confirm({
            title: $L('取消发送'),
            content: $L('你确定要取消发送吗？'),
            okType: 'danger',
            onOk: () => {
                if (!sending.cancel(message.id)) {
                    toast.warning($L('消息已发送，不可取消'))
                }
            },
        })
    })
}

function react(symbol: string) {
    const message = current.value
    run(() => message && toggleEmoji(message, symbol))
}

function moreEmoji() {
    const message = current.value
    run(() => {
        emojiMessage.value = message
        emojiOpen.value = true
    })
}

function onEmojiPick(symbol: string) {
    emojiOpen.value = false
    if (emojiMessage.value) {
        toggleEmoji(emojiMessage.value, symbol)
    }
}

// —— 跟随滚动、自动关闭 ——
function selectingText(): boolean {
    const selection = document.getSelection()
    return !!selection?.toString() && !!bounds?.contains(selection.anchorNode)
}

const closeOnScroll = useThrottleFn(() => {
    if (keyboardSettling === 0 && !selectingText()) {
        close()
    }
}, SCROLL_CLOSE_THROTTLE)

useEventListener(() => bounds, 'scroll', () => {
    if (open.value) {
        place()
        void closeOnScroll()
    }
}, {capture: true, passive: true})

watch(() => keyboard.show, visible => {
    if (visible || !open.value) {
        return
    }
    keyboardSettling++
    setTimeout(() => {
        keyboardSettling--
        if (open.value) {
            place()
        }
    }, KEYBOARD_SETTLE)
})

useEventListener(window, 'dragenter', close)

// 消息没了（撤回、临时消息发出去换成正式消息）时关掉
watch(() => context.messages, rows => {
    const id = messageId.value
    if (id && !rows.some(row => row.id === id)) {
        close()
    }
})

defineExpose({open: show, close})
</script>

<template>
    <DooPopover ref="popover" v-model:open="open" trigger="manual" :placement="atPoint ? 'bottom-start' : 'top'" class="absolute">
        <template #content>
            <div class="py-[5px] select-none" @contextmenu.prevent>
                <ul v-if="current && !current.created_at" class="mt-0.5 -mb-3.5 flex items-center justify-center p-2">
                    <li class="mb-3.5 flex h-13 w-15 cursor-pointer flex-col items-center justify-between" @click="cancelSend">
                        <DooIcon :icon="MessagesSquare" class="text-[22px]" />
                        <span class="max-w-full truncate px-px text-[12px]">{{ $L('取消发送') }}</span>
                    </li>
                </ul>
                <template v-else>
                    <ul class="-mb-2 grid w-79 grid-cols-[repeat(auto-fill,60px)] justify-between p-2 min-[390px]:max-md:touch:w-94">
                        <li
                            v-for="item in items"
                            :key="item.label"
                            class="mb-3.5 flex h-13 w-15 cursor-pointer flex-col items-center justify-between active:opacity-60"
                            @click="run(item.run)"
                        >
                            <DooIcon :icon="item.icon" :fill="item.fill" class="text-[22px]" />
                            <span class="max-w-full truncate px-px text-[12px]">{{ item.label }}</span>
                        </li>
                    </ul>
                    <div class="relative border-t border-separator">
                        <ul class="emoji-font flex w-79 items-center overflow-x-auto px-1 pt-2 pb-0.5 [scrollbar-width:none] min-[390px]:max-md:touch:w-94">
                            <li
                                v-for="symbol in emojis"
                                :key="symbol"
                                class="flex h-[30px] w-11 shrink-0 cursor-pointer items-center justify-center text-[22px] active:opacity-60 touch:text-[24px] min-[390px]:max-md:touch:w-[46px]"
                                @click="react(symbol)"
                            >
                                {{ symbol }}
                            </li>
                            <li class="h-[30px] w-[54px] shrink-0" />
                        </ul>
                        <button
                            type="button"
                            class="absolute top-2 right-0 flex h-[30px] w-[54px] cursor-pointer items-center justify-center bg-linear-to-r from-transparent to-surface-overlay to-20% text-[24px] text-text-2"
                            :aria-label="$L('更多')"
                            @click="moreEmoji"
                        >
                            <DooIcon :icon="CirclePlus" />
                        </button>
                    </div>
                </template>
            </div>
        </template>
    </DooPopover>
    <DooModal v-model:open="emojiOpen" width="auto" bare mask-closable>
        <EmojiPanel emoji-only @emoji="onEmojiPick" />
    </DooModal>
    <TextSelectDrawer v-model:open="textSelect.open" :text="textSelect.text" :source="textSelect.source" />
    <TodoSettingModal v-model:open="todoOpen" :message="todoMessage" />
</template>
