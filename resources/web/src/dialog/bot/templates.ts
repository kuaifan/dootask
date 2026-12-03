/**
 * 机器人命令的回复（模板消息 msg.type 为 /help、/list 等），渲染成 Markdown
 * - ~文字~ 渲染成可点击的命令（.mark-set，点击填进输入框）
 * - /api 的接口文档按界面语言取中文或英文版（api.zh.md / api.en.md），填入接口地址、版本号
 * - 不认识的命令返回 null（由调用方显示"不支持的指令"）
 */
import {$L, languageName} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {escapeHtml} from '@/utils/html'
import apiEn from './api.en.md?raw'
import apiZh from './api.zh.md?raw'

export interface BotTemplateMessage {
    type?: string
    data?: unknown
    /** 当前用户是否机器人管理员（/help 显示管理命令、命令带机器人 ID 参数） */
    manager?: boolean
    version?: string
    email?: string
}

interface BotData {
    userid?: number | string
    nickname?: string
    clear_day?: number | string
    clear_at?: string
    token?: string
    webhook_url?: string
    list?: {id: number, name: string, type?: string}[]
}

const SEPARATOR = '| ------ | ------ |'

/** 用户填的内容（名称、地址等）原样显示 */
function text(value: unknown): string {
    return escapeHtml(String(value ?? ''))
}

function command(cmd: string): string {
    return `<span class="mark-color mark-set">${cmd}</span>`
}

/** 标题 + 属性 / 结果表 */
function detailTable(title: string, rows: [string, unknown][]): string {
    return [
        `### ${title}`,
        '',
        `| ${$L('属性')} | ${$L('结果')} |`,
        SEPARATOR,
        ...rows.map(([label, value]) => `| ${label} | ${text(value)} |`),
    ].join('\n')
}

function idRows(data: BotData): [string, unknown][] {
    return [[$L('机器人ID'), data.userid], [$L('机器人名称'), data.nickname]]
}

function commandTable(title: string, rows: [string, string][]): string[] {
    return [`### ${title}`, '', `| ${$L('命令')} | ${$L('说明')} |`, SEPARATOR, ...rows.map(([cmd, desc]) => `| ${command(cmd)} | ${desc} |`), '']
}

function help(manager: boolean): string {
    const id = ` {${manager ? $L('机器人ID') : ''}}`
    return [
        ...commandTable($L('您可以通过发送以下命令来控制我'), manager
            ? [['/list', $L('机器人列表')], [`/newbot (${$L('机器人名称')})`, $L('创建机器人')]]
            : [['/info', $L('查看机器人详情')]]),
        ...commandTable($L('修改机器人'), [
            [`/setname${id} (${$L('机器人名称')})`, $L('修改机器人名称')],
            [`/deletebot${id}`, $L('删除机器人')],
            [`/clearday${id} (${$L('天数')})`, $L('设置保留消息时间（默认30天）')],
            [`/webhook${id} [url]`, $L('设置消息Webhook（详情请看 API接口文档）')],
        ]),
        ...commandTable($L('机器人设置'), [[`/token${id}`, $L('生成Token令牌')], [`/revoke${id}`, $L('撤销机器人Token令牌')]]),
        ...commandTable($L('会话管理'), [[`/dialog${id} [${$L('搜索关键词')}]`, $L('查看会话ID')]]),
        ...commandTable($L('API接口文档'), [['/api', $L('查看接口列表')]]),
    ].join('\n').trim()
}

function api(msg: BotTemplateMessage): string {
    const variables: Record<string, string> = {
        sendApiUrl: apiUrl('dialog/msg/sendtext'),
        version: String(msg.version ?? ''),
        sessionDesc: /^(ai-|user-session-)/.test(msg.email ?? '') ? '' : ` <span class="text-text-4 pl-1">(${$L('该机器人不支持')})</span>`,
    }
    const template = languageName.startsWith('zh') ? apiZh : apiEn
    return template.replace(/\{\{([^}]+)\}\}/g, (_, key: string) => variables[key] ?? key).trim()
}

/** 机器人命令回复的 Markdown；/hello 和不认识的命令返回 null */
export function botTemplate(msg: BotTemplateMessage): string | null {
    const data = (msg.data ?? {}) as BotData
    switch (msg.type) {
        case '/help':
            return help(!!msg.manager)
        case '/list':
            return [
                `### ${$L('我的机器人')}`,
                '',
                `| ID | ${$L('名称')} | ${$L('清理时间')} | Webhook |`,
                '| ------ | ------ | ------ | ------ |',
                ...(Array.isArray(msg.data) ? msg.data as BotData[] : []).map(item => `| ${text(item.userid)} | ${text(item.nickname)} | ${text(item.clear_day)} | ${item.webhook_url ? '√' : ''} |`),
            ].join('\n')
        case '/info':
            return detailTable($L('机器人详情'), [...idRows(data), [$L('保留消息时间'), data.clear_day], [$L('最后一次清理时间'), data.clear_at]])
        case '/newbot':
            return detailTable($L('创建成功'), idRows(data))
        case '/setname':
            return detailTable($L('设置名称成功'), idRows(data))
        case '/deletebot':
            return detailTable($L('删除成功'), idRows(data))
        case '/token':
            return detailTable($L('生成Token令牌'), [
                [`<span class="whitespace-nowrap">${$L('机器人ID')}</span>`, data.userid],
                [`<span class="whitespace-nowrap">${$L('机器人名称')}</span>`, data.nickname],
                ['Token', data.token],
            ])
        case '/revoke':
            return detailTable($L('撤销机器人Token令牌'), idRows(data))
        case '/webhook':
            return detailTable($L('设置Webhook地址'), [...idRows(data), [$L('Webhook地址'), data.webhook_url]])
        case '/clearday':
            return detailTable($L('设置保留消息时间'), [...idRows(data), [$L('清理周期'), `${data.clear_day} ${$L('[day_unit].天')}`], [$L('下次清理'), data.clear_at]])
        case '/dialog':
            return [
                `### ${$L('机器人')} ${text(data.nickname)} (ID:${text(data.userid)}) ${$L('已加入的会话')}：`,
                '',
                `| ${$L('会话ID')} | ${$L('会话名称')} |`,
                SEPARATOR,
                ...(data.list ?? []).map(item => `| ${item.id} | ${text(item.name)}${item.type === 'user' ? ` (${$L('个人')})` : ''} |`),
            ].join('\n')
        case '/api':
            return api(msg)
        default:
            return null
    }
}
