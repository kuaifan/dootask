/**
 * 交给应用的宿主方法（SDK 2.x 第 4 节的接口在主程序这边的实现），由协议会话按方法名调用
 * - 参数和返回值是对应用的外部接口，名称、格式以 docs/microapp-window/contract.md 为准
 * - 文字由应用翻译好再传，这里不再翻译
 * - 窗口类接口（第 4.5 节）只有窗口有；扩展、浏览器桥接没有，调用时会话回 unsupported
 * - 令牌、用户、操作主程序的命令由 HostContext 提供：主程序里用登录身份（mainHostContext），浏览器桥接页用桥接令牌（bridge/）
 * - 以 `sdk.` 开头的是 SDK 内部用的接口，不算能力（capabilities）
 */
import {readFloatVisible, saveFloatVisible} from '@/ai/float-visible'
import {ApiError, request, type ApiData} from '@/api/client'
import {downloadUrl, openWindow} from '@/app/open'
import {windowState} from '@/app/window-state'
import {languageList, languageName} from '@/i18n'
import {isApp, isElectron} from '@/platform/env'
import {safeArea} from '@/platform/safe-area'
import {apiUrl} from '@/platform/url'
import type {ShellCommand, ShellCommands} from '@/shell/commands'
import {runAppCommand} from '@/shell/main-command'
import {themeName} from '@/system/theme'
import {dialog, type ConfirmOptions, type DialogOkType, type MessageOptions} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import type {ImageCrop, ImageValue} from '@/upload/image'
import {useUserBasicStore} from '@/user/basic'
import {splitKeys, type SelectKey, type SelectOptions} from '@/user/select/items'
import {useUserStore} from '@/user/store'
import {appToken, type AppToken} from './app-token'
import type {MicroAppQuery} from './config'
import {capsulePosition, type MicroAppCapsuleMenu, type MicroAppCapsulePosition, type MicroAppPresentation} from './menus'
import {HostError, PROTOCOL_VERSION, type HostMethods, type WelcomePayload} from './protocol'

/** 胶囊的位置和大小，right 是到窗口右边的距离 */
export interface CapsuleRect {
    top: number
    right: number
    width: number
    height: number
}

/** 窗口提供给宿主方法的控制 */
export interface HostWindowControl {
    presentation: () => MicroAppPresentation
    capsuleRect: () => CapsuleRect
    close: () => void
    /** 不允许弹出时抛 unsupported；没有的窗口（外部应用）不提供 popout 接口 */
    popout?: () => Promise<void>
    /** 没有胶囊的窗口（外部应用）不提供 setCapsuleMenus 接口 */
    setCapsuleMenus?: (menus: MicroAppCapsuleMenu[]) => void
    /** 临时改胶囊位置（null 恢复默认），返回实际位置；没有胶囊的窗口不提供 */
    setCapsulePosition?: (position: MicroAppCapsulePosition | null) => CapsuleRect
    /** 应用登记了 onBeforeClose：关闭前要先问它 */
    setBeforeClose: (enabled: boolean) => void
    /** 应用登记了 onNativeBack（null 为全部取消）：返回不离开，改发 native_back 给应用；indicator 为侧滑时画返回指示器 */
    setNativeBack: (options: NativeBackOptions | null) => void
    /** 应用里没处理的 Esc（SDK 转来），按在主程序里按 Esc 处理 */
    escape: () => void
    /** 打开本应用或其他应用的窗口入口 */
    openApp: (id: string, key: string, query?: MicroAppQuery) => Promise<void>
}

/** 应用登记 onNativeBack 时的选项（最后登记的为准） */
export interface NativeBackOptions {
    indicator: boolean
}

/** sdk.onNativeBack 的参数：false 为全部取消；true（旧版 SDK）或 {indicator} 为登记着，indicator 默认 true */
export function parseNativeBack(value: unknown): NativeBackOptions | null {
    if (value === false) {
        return null
    }
    return {indicator: !isRecord(value) || value.indicator !== false}
}

/** 取应用令牌；renew 时不用缓存（接口返回令牌失效后重换） */
export type AppTokenSource = (renew?: boolean) => Promise<AppToken>

/** 操作主程序的命令（shell/commands.ts） */
export type HostCommand = <K extends ShellCommand>(name: K, arg: ShellCommands[K]) => void

type SelectUsersModal = (value: SelectKey[], options: SelectOptions) => Promise<SelectKey[] | null>

type SelectImageModal = (crop: ImageCrop) => Promise<ImageValue | null>

/** 宿主方法依赖的环境 */
export interface HostContext {
    appid: string
    /** 窗口控制；扩展、浏览器桥接没有窗口 */
    win: HostWindowControl | null
    /** 打开选人弹窗（宿主容器里只有一个） */
    selectUsers: SelectUsersModal
    /** 打开选图窗口（宿主容器里只有一个） */
    selectImage: SelectImageModal
    token: AppTokenSource
    /** 交给应用的当前用户（不含登录 token） */
    user: () => Record<string, unknown>
    command: HostCommand
    download: (url: string) => void
}

/** 主程序里的宿主环境（iframe 窗口、Electron 外部应用宿主页）：用登录身份换令牌，命令本窗口没处理时转给主窗口 */
export function mainHostContext(appid: string, win: HostWindowControl | null, selectUsers: SelectUsersModal, selectImage: SelectImageModal): HostContext {
    return {
        appid,
        win,
        selectUsers,
        selectImage,
        token: renew => appToken(appid, renew),
        user: () => appUserInfo(),
        command: runAppCommand as HostCommand,
        download: url => downloadUrl(url, false),
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

function ids(value: unknown, name: string): number[] {
    if (!Array.isArray(value)) {
        throw new HostError('invalid_args', `${name} must be an array`)
    }
    return value.map(Number).filter(id => Number.isInteger(id) && id > 0)
}

function positiveId(value: unknown, name: string): number {
    const id = Number(value)
    if (!Number.isInteger(id) || id <= 0) {
        throw new HostError('invalid_args', `${name} must be a positive integer`)
    }
    return id
}

function optionalText(value: unknown): string | undefined {
    return typeof value === 'string' && value ? value : undefined
}

/** 交给应用的用户信息：去掉登录 token */
export function appUserInfo(user: Record<string, unknown> = useUserStore().info): Record<string, unknown> {
    const info = {...user}
    delete info.token
    delete info.changepass
    return info
}

function platform(): 'web' | 'electron' | 'app' {
    return isElectron ? 'electron' : isApp ? 'app' : 'web'
}

const DIALOG_OK_TYPES = new Set<DialogOkType>(['primary', 'danger', 'warning'])

function dialogOkType(value: unknown): DialogOkType | undefined {
    return typeof value === 'string' && DIALOG_OK_TYPES.has(value as DialogOkType)
        ? value as DialogOkType
        : undefined
}

/** 弹框参数：{title, content, okText, cancelText, okType}，content 为纯文本（支持 \n 换行） */
function dialogOptions(input: unknown): MessageOptions & ConfirmOptions {
    const options = isRecord(input) ? input : {content: String(input ?? '')}
    return {
        title: optionalText(options.title),
        content: typeof options.content === 'string' ? options.content : '',
        okText: optionalText(options.okText),
        cancelText: optionalText(options.cancelText),
        okType: dialogOkType(options.okType),
    }
}

/** 带复选框的确认框：返回 {confirmed, checked}（取消时 checked 恒为 false） */
export async function appDialogConfirmCheck(input: unknown): Promise<{confirmed: boolean, checked: boolean}> {
    const options = isRecord(input) ? input : {}
    const checkbox = isRecord(options.checkbox) ? options.checkbox : null
    const label = optionalText(checkbox?.label)
    if (!label) {
        throw new HostError('invalid_args', 'checkbox.label is required')
    }
    let checked = checkbox?.checked === true
    const confirmed = await dialog.confirm({
        ...dialogOptions(options),
        checkbox: {
            label,
            tip: optionalText(checkbox?.tip),
            checked,
            danger: checkbox?.danger === true,
        },
        onOk: value => {
            checked = value
        },
    })
    return {confirmed, checked: confirmed && checked}
}

/** 输入框：确定返回输入值，取消返回 null */
export function appDialogInput(input: unknown): Promise<string | null> {
    const options = isRecord(input) ? input : {}
    const maxlength = typeof options.maxlength === 'number' && options.maxlength > 0
        ? Math.floor(options.maxlength)
        : undefined
    return dialog.input({
        title: optionalText(options.title),
        value: typeof options.value === 'string' || typeof options.value === 'number' ? options.value : undefined,
        placeholder: optionalText(options.placeholder),
        okText: optionalText(options.okText),
        okType: dialogOkType(options.okType),
        cancelText: optionalText(options.cancelText),
        multiline: options.multiline === true,
        maxlength,
        numeric: options.numeric === true,
        autofocus: options.autofocus !== false,
    })
}

/**
 * 用应用令牌调用主程序接口：令牌失效时重换一次再试；
 * 没有权限转成 permission_denied，其他失败转成 api_error（data 为 {ret, msg, data}）
 */
export async function appRequest(token: AppTokenSource, path: unknown, input: unknown): Promise<unknown> {
    if (typeof path !== 'string' || !path.trim()) {
        throw new HostError('invalid_args', 'path is required')
    }
    const options = isRecord(input) ? input : {}
    const send = async (token: string) => (await request(path.trim().replace(/^\/?(api\/)?/, ''), {
        method: options.method === 'post' ? 'post' : 'get',
        data: isRecord(options.data) ? options.data as ApiData : undefined,
        headers: isRecord(options.headers) ? options.headers as Record<string, string> : undefined,
        bearer: token,
        checkProfile: false,
        departmentOwner: false,
    })).data
    try {
        try {
            return await send((await token()).token)
        } catch (error) {
            if (error instanceof ApiError && error.ret === -1) {
                return await send((await token(true)).token)
            }
            throw error
        }
    } catch (error) {
        if (error instanceof HostError) {
            throw error
        }
        if (error instanceof ApiError) {
            if (error.ret === -4030) {
                throw new HostError('permission_denied', error.message, error.data)
            }
            if (error.ret === -1) {
                throw new HostError('auth_failed', error.message)
            }
            throw new HostError('api_error', error.message, {ret: error.ret, msg: error.message, data: error.data})
        }
        throw new HostError('api_error', String(error))
    }
}

/** selectUsers 的参数换成选人弹窗的选项；返回 {users, groups}，取消时抛 cancelled */
export async function appSelectUsers(input: unknown, open: (value: SelectKey[], options: SelectOptions) => Promise<SelectKey[] | null>): Promise<{users: number[], groups: number[]}> {
    const params = isRecord(input) ? input : {}
    const list = (value: unknown) => Array.isArray(value) ? value.map(Number).filter(id => id > 0) : undefined
    const before = typeof params.beforeSubmit === 'function' ? params.beforeSubmit as (value: unknown) => unknown : null
    const options: SelectOptions = {
        title: optionalText(params.title),
        placeholder: optionalText(params.placeholder),
        multipleMax: typeof params.max === 'number' ? params.max : undefined,
        uncancelable: list(params.locked),
        disabledChoice: list(params.disabled),
        projectId: typeof params.projectId === 'number' ? params.projectId : undefined,
        dialogId: typeof params.dialogId === 'number' ? params.dialogId : undefined,
        showBot: params.includeBots === true,
        showDisable: params.includeDisabled === true,
        showDialog: params.includeGroups === true,
        onlyGroup: params.onlyGroups === true,
        beforeSubmit: before
            ? async keys => {
                const {userids, dialogids} = splitKeys(keys)
                return await before({users: userids, groups: dialogids}) !== false
            }
            : undefined,
    }
    const keys = await open(list(params.selected) ?? [], options)
    if (!keys) {
        throw new HostError('cancelled', 'cancelled')
    }
    const {userids, dialogids} = splitKeys(keys)
    return {users: userids, groups: dialogids}
}

/** selectImage 的参数换成上传的裁剪方式；返回 {url, path}，取消时抛 cancelled */
export async function appSelectImage(input: unknown, open: SelectImageModal): Promise<{url: string, path: string}> {
    const params = isRecord(input) ? input : {}
    const size = (value: unknown) => typeof value === 'number' && value > 0 ? Math.round(value) : 0
    const image = await open({
        width: size(params.width),
        height: size(params.height),
        whcut: params.crop === true ? 'cover' : 'percentage',
    })
    if (!image) {
        throw new HostError('cancelled', 'cancelled')
    }
    return {url: image.url, path: image.path}
}

async function hostPreference(key: unknown): Promise<unknown> {
    if (key === 'ai.float_button') {
        return await readFloatVisible()
    }
    throw new HostError('invalid_args', `unknown preference: ${String(key)}`)
}

async function setHostPreference(key: unknown, value: unknown): Promise<void> {
    if (key === 'ai.float_button') {
        await saveFloatVisible(value !== false)
        return
    }
    throw new HostError('invalid_args', `unknown preference: ${String(key)}`)
}

/** 打开外部窗口：Electron 独立窗口，其他端浏览器新标签 */
function appOpenWindow(url: unknown, input: unknown): void {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        throw new HostError('invalid_args', 'url must be an absolute http(s) address')
    }
    const options = isRecord(input) ? input : {}
    const size = (value: unknown) => typeof value === 'number' && value > 0 ? value : undefined
    openWindow(url, {
        title: optionalText(options.title),
        window: isElectron ? {width: size(options.width), height: size(options.height)} : undefined,
    })
}

/** 一个应用的宿主方法表 */
export function hostMethods(ctx: HostContext): HostMethods {
    const {win, command} = ctx
    const methods: HostMethods = {
        // 4.2 身份和请求
        'getAppToken': async () => {
            const {token, expiredAt} = await ctx.token()
            return {token, expired_at: expiredAt}
        },
        'getUserInfo': () => ctx.user(),
        'fetchUsers': async (list: unknown) => {
            const store = useUserBasicStore()
            const users = await Promise.all(ids(list, 'ids').map(id => store.load(id)))
            return users.filter(user => !!user)
        },
        'request': (path: unknown, options: unknown) => appRequest(ctx.token, path, options),

        // 4.3 界面
        'toast.success': (text: unknown) => toast.success(String(text ?? '')),
        'toast.error': (text: unknown) => toast.error(String(text ?? '')),
        'toast.warning': (text: unknown) => toast.warning(String(text ?? '')),
        'toast.info': (text: unknown) => toast.info(String(text ?? '')),
        'dialog.alert': (options: unknown) => dialog.info(dialogOptions(options)),
        'dialog.info': (options: unknown) => dialog.info(dialogOptions(options)),
        'dialog.success': (options: unknown) => dialog.success(dialogOptions(options)),
        'dialog.warning': (options: unknown) => dialog.warning(dialogOptions(options)),
        'dialog.error': (options: unknown) => dialog.error(dialogOptions(options)),
        'dialog.confirm': (options: unknown) => dialog.confirm(dialogOptions(options)),
        'dialog.confirmCheck': (options: unknown) => appDialogConfirmCheck(options),
        'dialog.input': (options: unknown) => appDialogInput(options),
        'selectUsers': (options: unknown) => appSelectUsers(options, ctx.selectUsers),
        'selectImage': (options: unknown) => appSelectImage(options, ctx.selectImage),
        'previewImage': (urls: unknown, index: unknown) => {
            const list = (Array.isArray(urls) ? urls : [urls]).filter((url): url is string => typeof url === 'string' && !!url)
            if (list.length === 0) {
                throw new HostError('invalid_args', 'urls is required')
            }
            command('media.preview', {index: typeof index === 'number' ? index : 0, list: list.map(src => ({src, width: 0, height: 0}))})
        },
        'download': (url: unknown) => {
            if (typeof url !== 'string' || !url) {
                throw new HostError('invalid_args', 'url is required')
            }
            ctx.download(url)
        },

        // 4.4 操作主程序
        'openTask': (id: unknown) => {
            command('task.open', positiveId(id, 'id'))
        },
        'addTask': (input: unknown) => {
            const params = isRecord(input) ? input : {}
            command('task.add', {
                project_id: typeof params.projectId === 'number' ? params.projectId : undefined,
                column_id: typeof params.columnId === 'number' ? params.columnId : undefined,
                name: optionalText(params.name),
                content: optionalText(params.content),
                times: Array.isArray(params.times) ? params.times.map(String).slice(0, 2) : undefined,
                owner: Array.isArray(params.owner) ? ids(params.owner, 'owner') : undefined,
            })
        },
        'openDialog': (id: unknown) => {
            command('dialog.open', positiveId(id, 'id'))
        },
        'openDialogWithUser': (userid: unknown) => {
            command('dialog.openUser', positiveId(userid, 'userid'))
        },
        'openUserCard': (userid: unknown) => {
            command('user.open', positiveId(userid, 'userid'))
        },
        'createGroup': (userids: unknown) => {
            command('group.create', userids === undefined ? undefined : ids(userids, 'userids'))
        },
        'startMeeting': (input: unknown) => {
            const params = isRecord(input) ? input : {}
            command('meeting.create', {
                userids: Array.isArray(params.userids) ? ids(params.userids, 'userids') : undefined,
                dialogId: typeof params.dialogId === 'number' ? params.dialogId : undefined,
            })
        },
        'joinMeeting': () => {
            command('meeting.join', undefined)
        },
        'openSearch': (keyword: unknown) => {
            command('search.open', optionalText(keyword))
        },
        'openAI': (input: unknown) => {
            const params = isRecord(input) ? input : {}
            command('ai.open', {prompt: optionalText(params.prompt), send: params.send === true})
        },
        'getHostPreference': (key: unknown) => hostPreference(key),
        'setHostPreference': (key: unknown, value: unknown) => setHostPreference(key, value),
    }
    if (!win) {
        return methods
    }
    return {
        ...methods,
        'openApp': (id: unknown, key: unknown, query: unknown) => {
            if (typeof id !== 'string' || !id || typeof key !== 'string' || !key) {
                throw new HostError('invalid_args', 'appid and key are required')
            }
            return win.openApp(id, key, isRecord(query) ? query as MicroAppQuery : undefined)
        },
        // 4.5 窗口
        'close': () => win.close(),
        'openWindow': (url: unknown, options: unknown) => appOpenWindow(url, options),
        'getPresentation': () => win.presentation(),
        'sdk.onBeforeClose': (enabled: unknown) => win.setBeforeClose(enabled !== false),
        'sdk.onNativeBack': (value: unknown) => win.setNativeBack(parseNativeBack(value)),
        'sdk.escape': () => win.escape(),
        ...win.popout && {popout: win.popout},
        ...win.setCapsuleMenus && {
            setCapsuleMenus: (menus: unknown) => {
                const list = Array.isArray(menus) ? menus.filter(isRecord) : []
                win.setCapsuleMenus!(list
                    .map(item => ({label: String(item.label ?? '').trim(), value: String(item.value ?? '').trim()}))
                    .filter(item => item.label && item.value))
            },
        },
        ...win.setCapsulePosition && {
            setCapsulePosition: (position: unknown) => {
                if (position !== null && !isRecord(position)) {
                    throw new HostError('invalid_args', 'position must be an object or null')
                }
                return win.setCapsulePosition!(capsulePosition(position))
            },
        },
    }
}

/** 应用和主程序之间的通道（第 6.2 节） */
export type HostChannel = 'frame' | 'electron' | 'app' | 'bridge'

/** welcome 的内容（第 6.1 节） */
export async function welcomePayload(ctx: HostContext, key: string, methods: HostMethods, channel: HostChannel): Promise<WelcomePayload> {
    const {appid, win} = ctx
    const {token, expiredAt} = await ctx.token()
    const presentation = win?.presentation() ?? null
    return {
        appid,
        key,
        token,
        token_expired_at: expiredAt,
        env: {channel, platform: platform(), presentation, mobile: windowState.portrait, protocol: PROTOCOL_VERSION},
        state: {
            theme: themeName.value,
            language: languageName,
            languageList,
            user: ctx.user(),
            system: {version: window.systemInfo.version, title: window.systemInfo.title, baseUrl: apiUrl('../').replace(/\/$/, '')},
            safe_area: safeArea(),
            capsule: win?.capsuleRect() ?? null,
            presentation,
        },
        capabilities: Object.keys(methods).filter(name => !name.startsWith('sdk.')),
    }
}
