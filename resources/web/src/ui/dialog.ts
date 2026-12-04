/**
 * 对话框：确认框、提示框、输入框，与 DooModal 同在浮层栈里叠放、共用遮罩，渲染在 LayerHost
 *
 * dialog.confirm({title: $L('删除项目'), content: $L('确定要删除「(*)」吗？', name), okType: 'danger', onOk: () => removeProject(id)})
 * dialog.success($L('保存成功'))
 * const name = await dialog.input({title: $L('重命名'), value: file.name, onOk: value => rename(value)})
 *
 * - 文字由调用方用 $L 翻译好再传入（check:lang 才扫得到）；不传的标题、按钮文字用默认的「温馨提示」「确定」「取消」
 * - 正文转义后显示，只保留换行 <br> 与加粗 <b> / <strong>
 * - onOk 的返回值决定关不关：
 *   - 不返回：关闭
 *   - 返回 Promise：确定按钮转圈等结果（150ms 内回来不转），成功关闭（结果是文字时提示成功），失败留着（原因是文字或 Error 时提示错误，接口层已处理过的不重复提示）
 *   - 返回文字：提示错误并留着
 * - 提示框只有一个按钮，点它、Esc、返回都算确定，不等 onOk 的结果
 * - persistent：Esc、返回不响应，只能点按钮（如登录失效）
 * - signal：外部条件满足时关闭（如网络恢复），关闭结果同取消
 * - 确认框默认是问号图标，type 可以换成其他提示类型的图标（如网络异常用 error）
 * - 返回的 Promise：确定且关闭后为 true，取消（含 Esc、返回、次要按钮）为 false；输入框为输入的文字或 null
 * - 打开前先收起 App 键盘；App 里交给原生弹窗（盖得住原生页面），按钮走同一套处理，等结果时告诉原生关不关。
 *   带 signal 的仍用网页弹窗（原生弹窗关不掉），拿不到桥（如在 iframe 里）时也用网页弹窗
 */
import {reactive} from 'vue'
import {$L} from '@/i18n'
import {appModule, type AppButtonStyle} from '@/platform/app'
import {hideKeyboard} from '@/platform/keyboard'
import {toast} from './toast'

export type DialogType = 'confirm' | 'info' | 'success' | 'warning' | 'error'

/** 确定按钮的颜色 */
export type DialogOkType = 'primary' | 'danger' | 'warning'

export interface DialogCheckbox {
    /** 复选框文案 */
    label: string
    /** 复选框下方的说明（可选） */
    tip?: string
    /** 默认是否勾选，默认 false */
    checked?: boolean
    /** 按警示色（红色）显示说明（无说明时作用于复选框文案） */
    danger?: boolean
}

export interface MessageDialogCheckbox {
    label: string
    tip: string
    checked: boolean
    danger: boolean
}

export type OkResult = void | string | Promise<unknown>

interface CommonOptions {
    /** Esc、返回不响应 */
    persistent?: boolean
    /** 中止时关闭 */
    signal?: AbortSignal
}

export interface MessageOptions extends CommonOptions {
    title?: string
    content?: string
    okText?: string
    okType?: DialogOkType
    onOk?: () => void
}

export interface ConfirmOptions extends CommonOptions {
    /** 图标，默认 confirm（问号） */
    type?: DialogType
    title?: string
    content?: string
    okText?: string
    okType?: DialogOkType
    cancelText?: string
    /** 次要按钮（如「不保存」），放在取消前面 */
    extraText?: string
    /** 底部可选复选框（如「同时删除应用数据」）；确定时传给 onOk(checked) */
    checkbox?: DialogCheckbox
    onOk?: (checked: boolean) => OkResult
    onCancel?: () => void
    onExtra?: () => void
}

export interface InputOptions {
    title?: string
    value?: string | number
    placeholder?: string
    okText?: string
    okType?: DialogOkType
    cancelText?: string
    /** 多行（3–6 行自动增高），回车换行 */
    multiline?: boolean
    maxlength?: number
    /** 弹数字键盘 */
    numeric?: boolean
    /** 打开时聚焦输入框 */
    autofocus?: boolean
    onOk?: (value: string) => OkResult
    onCancel?: () => void
}

export type DialogAction = 'ok' | 'cancel' | 'extra'

interface DialogBase {
    id: number
    /** 关闭后为 false，退场动画播完再从列表移除 */
    open: boolean
    title: string
    okText: string
    okType: DialogOkType
    cancelText: string
}

export interface MessageDialog extends DialogBase {
    kind: 'message'
    /** 原始正文（交给原生弹窗用） */
    raw: string
    /** 图标 */
    type: DialogType
    /** 有取消按钮（确认框） */
    cancelable: boolean
    persistent: boolean
    /** 已转义的正文 HTML */
    content: string
    extraText: string
    /** 底部可选复选框（带复选框时走网页弹窗，不交给 App 原生弹窗） */
    checkbox?: MessageDialogCheckbox
    /** 返回 Promise 时等结果：resolve 关闭，reject 留着 */
    press: (action: DialogAction, checked?: boolean) => void | Promise<void>
}

export interface InputDialog extends DialogBase {
    kind: 'input'
    value: string
    placeholder: string
    multiline: boolean
    maxlength?: number
    numeric: boolean
    autofocus: boolean
    submit: (value: string) => Promise<void>
    cancel: () => void
}

export type DialogItem = MessageDialog | InputDialog

/** 打开中的对话框（按打开先后） */
export const dialogs = reactive<DialogItem[]>([])

let seed = 0

/** 正文转义，保留换行（\n / <br>）与加粗 <b>（<strong> 换成 <b>） */
export function dialogHtml(content: string): string {
    return content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r?\n/g, '<br>')
        .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
        .replace(/&lt;(\/?)(b|strong)&gt;/gi, '<$1b>')
}

/** 按 onOk 的规则等结果：可以关闭时 resolve，要留着时 reject（DooPopover 的确认气泡也用） */
export async function waitOk(result: OkResult): Promise<void> {
    if (!result) {
        return
    }
    if (typeof result === 'string') {
        toast.error(result)
        throw new Error(result)
    }
    let message: unknown
    try {
        message = await result
    } catch (error) {
        // 接口报错已由全局处理过的（登录失效、网络异常）不再提示
        const text = typeof error === 'string' ? error : error instanceof Error && !(error as {handled?: boolean}).handled ? error.message : ''
        if (text) {
            toast.error(text)
        }
        throw error
    }
    if (typeof message === 'string' && message) {
        toast.success(message)
    }
}

/** 关闭对话框（播放退场动画，播完由 LayerHost 调 removeDialog） */
export function closeDialog(id: number): void {
    const item = dialogs.find(item => item.id === id)
    if (item) {
        item.open = false
    }
}

export function removeDialog(id: number): void {
    const index = dialogs.findIndex(item => item.id === id)
    if (index > -1) {
        dialogs.splice(index, 1)
    }
}

function base(options: {title?: string, okText?: string, okType?: DialogOkType, cancelText?: string}) {
    return {
        id: ++seed,
        open: true,
        title: options.title || $L('温馨提示'),
        okText: options.okText || $L('确定'),
        okType: options.okType || 'primary',
        cancelText: options.cancelText || $L('取消'),
    }
}

function openMessage(type: Exclude<DialogType, 'confirm'>, options: MessageOptions | string): Promise<boolean> {
    const config = typeof options === 'string' ? {content: options} : options
    return new Promise(resolve => {
        const item: MessageDialog = {
            ...base(config),
            kind: 'message',
            type,
            cancelable: false,
            persistent: !!config.persistent,
            raw: config.content || '',
            content: dialogHtml(config.content || ''),
            extraText: '',
            // 只有一个按钮：点它、Esc、返回都算确定
            press: () => {
                closeDialog(item.id)
                config.onOk?.()
                resolve(true)
            },
        }
        push(item, config.signal, () => resolve(false))
    })
}

const OK_STYLES: Record<DialogOkType, Exclude<AppButtonStyle, 'cancel' | 'secondary'>> = {
    primary: 'default',
    danger: 'destructive',
    warning: 'warning',
}

/** 原生弹窗的 id */
function nativeId(item: DialogItem): string {
    return `dialog-${item.id}`
}

/** 等确定的结果，告诉原生关不关 */
function nativeWait(id: string, result: void | Promise<void>) {
    const eeui = appModule('eeui')
    Promise.resolve(result).then(() => eeui?.modalDone(id, true), () => eeui?.modalDone(id, false))
}

function showNativeMessage(item: MessageDialog): boolean {
    const eeui = appModule('eeui')
    if (!eeui) {
        return false
    }
    const actions: DialogAction[] = ['ok']
    const buttons: {text: string, style: AppButtonStyle, wait?: boolean}[] = [{text: item.okText, style: OK_STYLES[item.okType]}]
    if (item.cancelable) {
        buttons[0]!.wait = true
        if (item.extraText) {
            actions.push('extra')
            buttons.push({text: item.extraText, style: 'secondary'})
        }
        actions.push('cancel')
        buttons.push({text: item.cancelText, style: 'cancel'})
    }
    const id = nativeId(item)
    eeui.modalDialog({
        id,
        title: item.title,
        message: item.raw,
        icon: item.type === 'confirm' ? undefined : item.type,
        buttons,
    }, index => {
        const action = actions[index]
        if (!action) {
            return
        }
        const result = item.press(action)
        if (buttons[index]!.wait) {
            nativeWait(id, result)
        }
    })
    return true
}

function showNativeInput(item: InputDialog): boolean {
    const eeui = appModule('eeui')
    if (!eeui) {
        return false
    }
    const id = nativeId(item)
    eeui.modalInput({
        id,
        title: item.title,
        value: item.value,
        placeholder: item.placeholder,
        okText: item.okText,
        cancelText: item.cancelText,
        okStyle: OK_STYLES[item.okType],
        multiline: item.multiline,
        maxLength: item.maxlength,
        numeric: item.numeric,
    }, result => {
        if (result.event === 'ok') {
            nativeWait(id, item.submit(result.value))
        } else {
            item.cancel()
        }
    })
    return true
}

/** 打开；signal 中止时关闭（已关闭的不再处理） */
function push(item: MessageDialog, signal: AbortSignal | undefined, aborted: () => void) {
    if (signal?.aborted) {
        aborted()
        return
    }
    hideKeyboard()
    if (!signal && !item.checkbox && showNativeMessage(item)) {
        return
    }
    dialogs.push(item)
    signal?.addEventListener('abort', () => {
        if (item.open) {
            closeDialog(item.id)
            aborted()
        }
    }, {once: true})
}

export const dialog = {
    confirm(options: ConfirmOptions | string): Promise<boolean> {
        const config = typeof options === 'string' ? {content: options} : options
        const checkbox = config.checkbox?.label
            ? {
                    label: config.checkbox.label,
                    tip: config.checkbox.tip || '',
                    checked: !!config.checkbox.checked,
                    danger: !!config.checkbox.danger,
                }
            : undefined
        return new Promise(resolve => {
            const item: MessageDialog = {
                ...base(config),
                kind: 'message',
                type: config.type || 'confirm',
                cancelable: true,
                persistent: !!config.persistent,
                raw: config.content || '',
                content: dialogHtml(config.content || ''),
                extraText: config.extraText || '',
                checkbox,
                press: async (action, checked = checkbox?.checked ?? false) => {
                    if (action === 'ok') {
                        await waitOk(config.onOk?.(checked))
                        closeDialog(item.id)
                        resolve(true)
                        return
                    }
                    closeDialog(item.id)
                    if (action === 'extra') {
                        config.onExtra?.()
                    } else {
                        config.onCancel?.()
                    }
                    resolve(false)
                },
            }
            push(item, config.signal, () => resolve(false))
        })
    },

    info: (options: MessageOptions | string) => openMessage('info', options),
    success: (options: MessageOptions | string) => openMessage('success', options),
    warning: (options: MessageOptions | string) => openMessage('warning', options),
    error: (options: MessageOptions | string) => openMessage('error', options),

    input(options: InputOptions): Promise<string | null> {
        return new Promise(resolve => {
            const item: InputDialog = {
                ...base(options),
                kind: 'input',
                value: options.value == null ? '' : String(options.value),
                placeholder: options.placeholder || '',
                multiline: !!options.multiline,
                maxlength: options.maxlength,
                numeric: !!options.numeric,
                autofocus: !!options.autofocus,
                submit: async value => {
                    await waitOk(options.onOk?.(value))
                    closeDialog(item.id)
                    resolve(value)
                },
                cancel: () => {
                    closeDialog(item.id)
                    options.onCancel?.()
                    resolve(null)
                },
            }
            hideKeyboard()
            if (!showNativeInput(item)) {
                dialogs.push(item)
            }
        })
    },
}
