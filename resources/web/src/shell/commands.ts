/**
 * 主框架的全局命令：新建菜单、快捷键、用户菜单触发，具体实现由各领域登记
 * （新建任务在任务模块、创建群组在会话模块……主框架不直接依赖它们）
 * - 命令名和参数类型登记在 ShellCommands；实现返回 false 表示这次没处理（如没有要保存的任务）
 */
import type {AiAssistantRequest} from '@/ai/assistant'
import type {MicroAppOpenRequest} from '@/microapp/config'
import type {ReportDraft} from '@/report/draft'
import type {ReportTab} from '@/report/types'
import type {TaskAddPreset, TaskOperationRequest} from '@/task/types'
import type {TabName} from './tabs'

/** 查看器里的一张图片 / 一个视频；没有尺寸时为 0 */
export interface MediaItem {
    src: string
    width: number
    height: number
}

export interface ShellCommands {
    /** 新建任务，可带预设（项目、列表、时间、负责人等） */
    'task.add': TaskAddPreset | undefined
    /** 任务操作菜单（状态、收藏、发送、归档、移动、复制、删除、背景色） */
    'task.operation': TaskOperationRequest
    /** 保存当前打开的任务 */
    'task.save': void
    /** 打开任务详情（任务 ID；子任务打开所在主任务） */
    'task.open': number
    /** 打开任务详情并弹出「领取任务」（看板卡片、表格行上的领取按钮） */
    'task.receive': number
    /** AI 在任务消息里给的建议：采纳 / 忽略（dootask://ai-apply|ai-dismiss/... 链接） */
    'task.aiSuggestion': string
    'project.add': void
    /** 部门负责人视角设置（scopeOnly：只选部门范围，不改开关） */
    'project.ownerView': {scopeOnly?: boolean} | undefined
    /** 创建群组，可带预选成员（用户 ID） */
    'group.create': number[] | undefined
    /** 新会议，可带预选成员（用户 ID）、所在会话（会议消息发到这里） */
    'meeting.create': {userids?: number[], dialogId?: number} | undefined
    'meeting.join': void
    /** 加入会议消息里的会议（频道 ID、主题） */
    'meeting.open': {meetingid: string, name: string}
    /** 打开本服务器的会议链接（频道 ID） */
    'meeting.joinLink': string
    /** 打开项目邀请链接（邀请码），实现返回 false 时用内置窗口打开链接 */
    'project.invite': string
    /** 以浮窗打开 AI 助手（全局入口），可带 AI 助手私聊的分段 ID（AI 搜索"继续追问"）、预填的内容（send 为 true 时直接发送） */
    'ai.open': {sessionId?: number, prompt?: string, send?: boolean} | undefined
    /** 带场景打开 AI 助手（新建项目 / 任务、聊天输入、汇报整理、汇报分析，见 ai/assistant.ts） */
    'ai.assistant': AiAssistantRequest
    'search.open': string | undefined
    /** 打开会话（会话 ID） */
    'dialog.open': number
    /** 打开会话并定位到某条消息 */
    'dialog.locate': {dialogId: number, msgId: number}
    /** 发起接龙（msgId 为 0）/ 参与接龙（见 2.11） */
    'dialog.wordChain': {dialogId: number, msgId: number}
    /** 发起投票（会话 ID，见 2.11） */
    'dialog.vote': number
    /** 打开和某人的单聊（用户 ID） */
    'dialog.openUser': number
    /** 查看用户资料（用户 ID） */
    'user.open': number
    /** 图片 / 视频查看器：index 为序号或图片地址 */
    'media.preview': {index: number | string, list: MediaItem[]}
    /** 打开 OKR 详情（OKR ID） */
    'okr.open': number
    /** 打开应用的窗口入口（应用 ID、入口 key，可带 query 参数），由应用容器校验 */
    'microapp.open': MicroAppOpenRequest
    /** 打开客户端更新窗口 */
    'client.update': void
    /** 打开客户端下载 */
    'client.download': void
    /** 打开工作报告抽屉（不带标签时有未读打开"收到的汇报"，否则"我的汇报"） */
    'report.open': ReportTab | undefined
    /** 带内容打开新增汇报（AI 起草的日报 / 周报） */
    'report.draft': ReportDraft
    'export.task': void
    'export.overdue': void
    'export.checkin': void
    /** 桌面 MCP 服务器说明（Electron） */
    'mcp.helper': void
    /** 移动端点击当前所在的 Tab（如消息页滚到下一条未读） */
    'tab.reselect': TabName
}

export type ShellCommand = keyof ShellCommands

/** 可以不带参数的命令 */
export type VoidCommand = {[K in ShellCommand]: undefined extends ShellCommands[K] ? K : never}[ShellCommand]

type Handler<K extends ShellCommand> = (arg: ShellCommands[K]) => boolean | void

const commands = new Map<ShellCommand, Handler<never>>()

/** 登记命令的实现，返回撤销函数 */
export function registerCommand<K extends ShellCommand>(name: K, handler: Handler<K>): () => void {
    commands.set(name, handler as Handler<never>)
    return () => {
        if (commands.get(name) === handler) {
            commands.delete(name)
        }
    }
}

/** 执行命令；没有实现或实现返回 false 时返回 false */
export function runCommand<K extends ShellCommand>(...[name, arg]: undefined extends ShellCommands[K] ? [K, ShellCommands[K]?] : [K, ShellCommands[K]]): boolean {
    const handler = commands.get(name) as Handler<K> | undefined
    return !!handler && handler(arg as ShellCommands[K]) !== false
}
