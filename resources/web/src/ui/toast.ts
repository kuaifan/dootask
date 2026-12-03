/**
 * 轻提示与通知，渲染在 LayerHost
 * - 轻提示：上方居中，同类型同文字还在时只重新计时并弹一下，不叠加；最多 5 条
 * - 通知：宽屏右上角、窄屏顶部通栏（轻提示排在它下面），鼠标悬停暂停计时；最多 5 条
 * - 触屏下两者都可上滑关闭
 * - 消息通知（notice.message）：左边是头像、整张卡片可点，新的替换旧的，只保留一条
 * - 文字由调用方翻译好再传入：toast.success($L('保存成功'))
 * - App 里轻提示交给原生显示（盖得住原生页面）；拿不到桥（如在 iframe 里）时仍用网页提示。通知不交给原生
 */
import {markRaw, reactive, type VNode} from 'vue'
import {$L} from '@/i18n'
import {appModule} from '@/platform/app'

export type ToastType = 'success' | 'info' | 'warning' | 'error'

export interface ToastAction {
    label: string
    onClick: () => void
}

export interface ToastItem {
    id: number
    type: ToastType
    text: string
    action?: ToastAction
    /** 重复提示的次数，用来重放弹一下的动画 */
    bump: number
}

export interface NoticeOptions {
    /** 默认「温馨提示」 */
    title?: string
    desc?: string
    /** 秒，0 不自动关闭；默认 4.5，错误默认 6 */
    duration?: number
}

export interface MessageNoticeOptions {
    title: string
    desc: string
    /** 渲染头像（如 () => h(UserAvatar, {userid, size: 40})） */
    avatar: () => VNode
    onClick: () => void
    /** 秒，默认 6 */
    duration?: number
}

export interface NoticeItem {
    id: number
    type: Exclude<ToastType, 'info'> | 'message'
    title: string
    desc?: string
    avatar?: () => VNode
    onClick?: () => void
}

const TOAST_MAX = 5
const NOTICE_MAX = 5
const TOAST_DURATION = 2500
const ACTION_DURATION = 5000

export const toastState = reactive({
    toasts: [] as ToastItem[],
    notices: [] as NoticeItem[],
})

// 计时不需要响应式：id → {timer, left: 剩余毫秒, start: 本轮开始时间}
const timers = new Map<number, {timer?: ReturnType<typeof setTimeout>, left: number, start: number}>()
let seed = 0

function startTimer(id: number, ms: number) {
    if (ms > 0) {
        timers.set(id, {left: ms, start: Date.now(), timer: setTimeout(() => closeToast(id), ms)})
    }
}

function stopTimer(id: number) {
    clearTimeout(timers.get(id)?.timer)
    timers.delete(id)
}

function trim(list: {id: number}[], max: number) {
    while (list.length > max) {
        closeToast(list[0]!.id)
    }
}

function showToast(type: ToastType, text: string, action?: ToastAction) {
    const eeui = appModule('eeui')
    if (eeui) {
        eeui.toast({message: text, type, duration: action ? ACTION_DURATION : TOAST_DURATION, ...action && {action: action.label}}, action?.onClick)
        return
    }
    if (!action) {
        const same = toastState.toasts.find(item => !item.action && item.type === type && item.text === text)
        if (same) {
            stopTimer(same.id)
            startTimer(same.id, TOAST_DURATION)
            same.bump++
            return
        }
    }
    const id = ++seed
    toastState.toasts.push({id, type, text, action, bump: 0})
    startTimer(id, action ? ACTION_DURATION : TOAST_DURATION)
    trim(toastState.toasts, TOAST_MAX)
}

function showNotice(type: Exclude<NoticeItem['type'], 'message'>, options: NoticeOptions | string, defaultDuration = 4.5) {
    const {title = $L('温馨提示'), desc, duration = defaultDuration} = typeof options === 'string' ? {desc: options} : options
    const id = ++seed
    toastState.notices.push({id, type, title, desc})
    startTimer(id, duration * 1000)
    trim(toastState.notices, NOTICE_MAX)
}

function showMessageNotice({title, desc, avatar, onClick, duration = 6}: MessageNoticeOptions) {
    toastState.notices.filter(item => item.type === 'message').forEach(item => closeToast(item.id))
    const id = ++seed
    toastState.notices.push({id, type: 'message', title, desc, avatar: markRaw(avatar), onClick})
    startTimer(id, duration * 1000)
    trim(toastState.notices, NOTICE_MAX)
}

/** 关闭一条轻提示或通知 */
export function closeToast(id: number): void {
    stopTimer(id)
    for (const list of [toastState.toasts, toastState.notices]) {
        const index = list.findIndex(item => item.id === id)
        if (index > -1) {
            list.splice(index, 1)
            return
        }
    }
}

/** 暂停计时（悬停在通知上） */
export function pauseToast(id: number): void {
    const item = timers.get(id)
    if (item?.timer) {
        clearTimeout(item.timer)
        item.left -= Date.now() - item.start
        item.timer = undefined
    }
}

/** 继续计时 */
export function resumeToast(id: number): void {
    const item = timers.get(id)
    if (item && !item.timer) {
        item.start = Date.now()
        item.timer = setTimeout(() => closeToast(id), item.left)
    }
}

export const toast = {
    /** action：右侧按钮（如「撤销」），带按钮时显示 5 秒 */
    success: (text: string, action?: ToastAction) => showToast('success', text, action),
    info: (text: string) => showToast('info', text),
    warning: (text: string) => showToast('warning', text),
    error: (text: string) => showToast('error', text),
}

export const notice = {
    success: (options: NoticeOptions | string) => showNotice('success', options),
    warning: (options: NoticeOptions | string) => showNotice('warning', options),
    error: (options: NoticeOptions | string) => showNotice('error', options, 6),
    message: showMessageNotice,
}
