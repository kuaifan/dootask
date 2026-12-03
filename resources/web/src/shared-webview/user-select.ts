/**
 * App 原生选择会员页（见 bridge.md「人员选择」userSelect.*）
 * - 网页 UserSelect / UserSelectModal 在 App 竖屏时改开原生页 userSelect，选项、已选值按打开时的 session 存下
 * - 原生确定时把已选交回网页，网页照常走 beforeSubmit、更新值、emit submit；beforeSubmit 不通过时原生页不关
 * - App 应用窗口里由主页面开（openRelayed），确定、关闭经原生转回应用窗口，在应用窗口里照常处理
 */
import {windowState} from '@/app/window-state'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {appWindowName, appWindowToMain, isAppWindow, onAppWindow} from '@/platform/app-window'
import {useUserBasicStore} from '@/user/basic'
import {isGroupKey, type GroupKey, type SelectKey, type SelectOptions} from '@/user/select/items'
import {invalidParams} from './dialog-session'
import {shellOpenNative, shellSendAppWindow} from './shell'
import {pickerRecent, pickerUser} from './user-picker'

export interface NativeSelectHandlers {
    /** 原生点确定：返回 false 时原生页不关 */
    submit: (keys: SelectKey[]) => Promise<boolean>
    /** 原生页关了（确定或取消） */
    close: () => void
}

interface SelectSession extends NativeSelectHandlers {
    options: SelectOptions
    value: SelectKey[]
}

const sessions = new Map<string, SelectSession>()
let sessionSeq = 0

/** App 竖屏时改开原生选择会员页；打开了返回 true，否则调用方照旧走网页弹窗 */
export function openNativeUserSelect(options: SelectOptions, value: SelectKey[], handlers: NativeSelectHandlers): boolean {
    if (isAppWindow) {
        return relayToMain(options, value, handlers)
    }
    const session = `select-${++sessionSeq}`
    sessions.set(session, {options, value, ...handlers})
    if (!shellOpenNative('userSelect', {session})) {
        sessions.delete(session)
        return false
    }
    return true
}

/** 应用窗口里开着的（id → 本页的处理），主页面经原生转来确定、关闭 */
const relayed = new Map<string, NativeSelectHandlers>()
let relaySeq = 0

function relayToMain(options: SelectOptions, value: SelectKey[], handlers: NativeSelectHandlers): boolean {
    if (!windowState.portrait) {
        return false
    }
    const id = `${appWindowName}-${++relaySeq}`
    relayed.set(id, handlers)
    // beforeSubmit 等函数留在本页（确定时转回来处理），选项里能转成 JSON 的交给主页面
    appWindowToMain({type: 'userSelect', id, options: JSON.parse(JSON.stringify(options)) as SelectOptions, value})
    return true
}

if (isAppWindow) {
    onAppWindow('userSelectSubmit', ({id, call, keys}) => {
        const handlers = relayed.get(id)
        void (handlers ? handlers.submit(keys) : Promise.resolve(false))
            .catch(() => false)
            .then(ok => appWindowToMain({type: 'userSelectSubmitted', call, ok}))
    })
    onAppWindow('userSelectClose', ({id}) => {
        relayed.get(id)?.close()
        relayed.delete(id)
    })
}

const relayCalls = new Map<number, (ok: boolean) => void>()
let relayCallSeq = 0

/** 主页面：替应用窗口（window 为应用入口）开原生页，确定、关闭转回应用窗口；没开成当作关闭 */
export function openRelayedUserSelect(window: string, id: string, options: SelectOptions, value: SelectKey[]): void {
    const opened = openNativeUserSelect(options, value, {
        submit: keys => new Promise(resolve => {
            const call = ++relayCallSeq
            relayCalls.set(call, resolve)
            shellSendAppWindow(window, {type: 'userSelectSubmit', id, call, keys})
        }),
        close: () => shellSendAppWindow(window, {type: 'userSelectClose', id}),
    })
    if (!opened) {
        shellSendAppWindow(window, {type: 'userSelectClose', id})
    }
}

/** 主页面：应用窗口回了确定的结果 */
export function settleRelayedUserSelect(call: number, ok: boolean): void {
    relayCalls.get(call)?.(ok)
    relayCalls.delete(call)
}

function requireSelect(session: unknown): SelectSession {
    const entry = sessions.get(String(session))
    if (!entry) {
        invalidParams()
    }
    return entry
}

/** 原生的选项键：成员 u:ID，群 d:ID */
const nativeKey = (key: SelectKey) => isGroupKey(key) ? key : `u:${key}`

/** 已选的成员、群（成员资料没缓存时去查，群只认会话列表里有的） */
async function initialItems(value: SelectKey[]) {
    const basics = useUserBasicStore()
    const dialogs = useDialogStore()
    const items = await Promise.all(value.map(async key => {
        if (isGroupKey(key)) {
            const dialog = dialogs.find(Number(key.slice(2)))
            return dialog ? pickerRecent(dialog) : null
        }
        const user = basics.users.get(key) ?? await basics.load(key).catch(() => undefined)
        return pickerUser(user ?? {userid: key})
    }))
    return items.filter(item => item !== null)
}

export function userSelectHandlers() {
    return {
        // scope：指定名单为成员列表（原生本地过滤），项目 / 会话范围为 {projectId, noProjectId, dialogId}，都没有为 null（全部来源）
        'userSelect.init': async ({session}: {session?: unknown}) => {
            const {options, value} = requireSelect(session)
            const {projectId, noProjectId, dialogId} = options
            return {
                title: options.title ?? $L('选择会员'),
                max: options.multipleMax ?? 0,
                target: options.onlyGroup ? 'groups' : options.showDialog ? 'dialogs' : 'users',
                humans: !options.showBot,
                showDisable: !!options.showDisable,
                selectAll: options.showSelectAll ?? true,
                scope: options.users ? options.users.map(pickerUser) : projectId || noProjectId || dialogId ? {projectId, noProjectId, dialogId} : null,
                locked: (options.uncancelable ?? []).map(nativeKey),
                disabled: (options.disabledChoice ?? []).filter((key): key is number => !isGroupKey(key)),
                initial: await initialItems(value),
            }
        },
        // keys 为原生的 u:ID / d:ID
        'userSelect.submit': ({session, keys}: {session?: unknown, keys?: unknown}) => {
            if (!Array.isArray(keys)) {
                invalidParams()
            }
            return requireSelect(session).submit(keys.map(String).map(key => key.startsWith('d:') ? key as GroupKey : Number(key.slice(2))))
        },
        'userSelect.close': ({session}: {session?: unknown}) => {
            sessions.get(String(session))?.close()
            sessions.delete(String(session))
            return true
        },
    }
}
