/**
 * 启动参数：地址栏上的 language、theme、userid、token（客户端打开网页、跨端跳转时带上）、command（深度链接）
 * - language、theme 写入本地设置；userid + token 交给会话初始化覆盖本地用户；单独的 token 给 /token 免登录页用
 * - command 是 JSON `{name, arg}`：浏览器里的 external 应用要操作主程序、又没有在线的客户端时打开的深度链接（shell/main-command.ts）
 * - 读完从地址栏去掉，刷新、复制链接都不会再带上
 *
 * 语言在 i18n 模块加载时就读取，所以 main.ts 必须第一个导入本模块，且本模块不能导入 i18n
 */

const SETTING_KEYS = {
    language: '__system:languageName__',
    theme: '__system:themeConf__',
} as const

const PARAMS = ['language', 'theme', 'userid', 'token', 'command']

export interface LaunchCommand {
    name: string
    arg: unknown
}

export interface LaunchUser {
    userid: number
    token: string
}

/**
 * 从地址里取出启动参数（history 模式在 search，hash 模式在 # 后面），返回参数和去掉参数后的地址
 */
export function takeLaunchParams(href: string): {params: Record<string, string>, url: string} {
    const url = new URL(href)
    const params: Record<string, string> = {}
    const take = (query: URLSearchParams) => {
        for (const key of PARAMS) {
            const value = query.get(key)
            if (value !== null) {
                params[key] = value
                query.delete(key)
            }
        }
    }
    take(url.searchParams)
    const index = url.hash.indexOf('?')
    if (index !== -1) {
        const query = new URLSearchParams(url.hash.slice(index + 1))
        take(query)
        const rest = query.toString()
        url.hash = url.hash.slice(0, index) + (rest ? `?${rest}` : '')
    }
    return {params, url: url.href}
}

function applyLaunchParams(): Record<string, string> {
    const {params, url} = takeLaunchParams(window.location.href)
    if (Object.keys(params).length === 0) {
        return params
    }
    for (const [name, key] of Object.entries(SETTING_KEYS)) {
        if (params[name]) {
            localStorage.setItem(key, params[name])
        }
    }
    window.history.replaceState(window.history.state, '', url)
    return params
}

const params = applyLaunchParams()
const userid = Number(params['userid'])

/** 地址栏带来的 token */
export const launchToken = params['token'] ?? ''

/** 地址栏带来的登录身份（userid + token），会话初始化时用它覆盖本地用户 */
export const launchUser: LaunchUser | null = userid > 0 && launchToken ? {userid, token: launchToken} : null

function parseCommand(raw: string | undefined): LaunchCommand | null {
    try {
        const value: unknown = raw ? JSON.parse(raw) : null
        return value && typeof value === 'object' && typeof (value as LaunchCommand).name === 'string' ? value as LaunchCommand : null
    } catch {
        return null
    }
}

/** 深度链接带来的命令 */
export const launchCommand = parseCommand(params['command'])
