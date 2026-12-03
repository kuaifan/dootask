/**
 * AI 助手欢迎页的提示卡片：按页面场景提供，点击把文字填入输入框
 * - 每次随机显示 3–6 条：置顶的排在前面，再尽量每种类型各取一条，不够随机补齐
 * - 文案走 $L 翻译；带 (*) 的填入当前数据（逾期数量、今天的任务名、私聊对象、群组名），取不到时用 fallback，没有 fallback 就不显示
 */
import type {Component} from 'vue'
import {Calendar, ChartNoAxesColumn, Check, CircleAlert, Clipboard, Clock, FileText, Flag, Folder, Link, List, MessageSquare, Plus, Search, Send, SquareCheckBig, SquarePen, User} from 'lucide-vue-next'
import {currentDialog, dialogModalOpen} from '@/dialog/open'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {useTaskStore} from '@/task/store'
import type {PageRoute} from './page-context'

export const PROMPT_ICONS = {
    task: SquareCheckBig,
    list: List,
    search: Search,
    calendar: Calendar,
    document: FileText,
    plus: Plus,
    message: MessageSquare,
    chart: ChartNoAxesColumn,
    alert: CircleAlert,
    folder: Folder,
    edit: SquarePen,
    user: User,
    send: Send,
    clock: Clock,
    check: Check,
    flag: Flag,
    clipboard: Clipboard,
    link: Link,
} satisfies Record<string, Component>

/** 类型：查询 / 推进 / 同步 / 复盘（随机抽取时保证多样性） */
type PromptType = 'query' | 'action' | 'sync' | 'review'

/** 填入的数据：逾期数量、今天的任务名、私聊对象、群组名；today 只是条件（今天有到期任务） */
type PromptArg = 'overdue' | 'today' | 'task' | 'user' | 'group'

export interface PromptDef {
    text: string
    icon: keyof typeof PROMPT_ICONS
    type: PromptType
    pin?: boolean
    arg?: PromptArg
    fallback?: string
}

export type PromptIcon = keyof typeof PROMPT_ICONS

export interface WelcomePrompt {
    text: string
    icon: Component
    /** 图标名（App 原生页按名字取图标） */
    iconName: PromptIcon
}

export type PromptScene = keyof typeof SCENES

const SCENES = {
    dashboard: [
        {text: '列出我的 (*) 个逾期任务', icon: 'alert', type: 'query', pin: true, arg: 'overdue'},
        {text: '今天到期任务有哪些？', icon: 'calendar', type: 'query', pin: true, arg: 'today'},
        {text: '按优先级排今天任务', icon: 'flag', type: 'action'},
        {text: '汇总逾期任务并给方案', icon: 'alert', type: 'review'},
        {text: '本周到期任务有哪些？', icon: 'list', type: 'query'},
        {text: '找出最近停滞的任务', icon: 'alert', type: 'review'},
        {text: '哪些任务缺负责人或截止？', icon: 'edit', type: 'review'},
        {text: '我需要协助的任务清单', icon: 'user', type: 'query'},
        {text: '生成今日工作同步文案', icon: 'message', type: 'sync'},
        {text: '生成本周周报草稿', icon: 'document', type: 'sync'},
        {text: '按项目汇总未完成任务', icon: 'folder', type: 'query'},
        {text: '未来7天到期任务清单', icon: 'calendar', type: 'query'},
        {text: '本周已完成任务回顾', icon: 'clipboard', type: 'review'},
        {text: '找出无描述的任务', icon: 'edit', type: 'review'},
        {text: '子任务未完成的主任务', icon: 'task', type: 'review'},
        {text: '搜索“风险/延期/阻塞”', icon: 'search', type: 'query'},
        {text: '帮我列出今天3个目标', icon: 'flag', type: 'action'},
        {text: '总结「(*)」的进展', icon: 'clipboard', type: 'review', arg: 'task'},
        {text: '生成给老板的简短进度', icon: 'send', type: 'sync'},
    ],
    projectList: [
        {text: '我参与的项目有哪些？', icon: 'folder', type: 'query'},
        {text: '按关键词搜索项目', icon: 'search', type: 'query'},
        {text: '哪些项目逾期最严重？', icon: 'alert', type: 'review'},
        {text: '对比项目健康度', icon: 'chart', type: 'review'},
        {text: '生成项目概览简报', icon: 'document', type: 'sync'},
        {text: '帮我创建一个新项目', icon: 'plus', type: 'action'},
        {text: '查看我负责的项目', icon: 'user', type: 'query'},
        {text: '查看已归档项目', icon: 'folder', type: 'query'},
        {text: '创建个人项目（个人待办）', icon: 'plus', type: 'action'},
        {text: '新建项目并设置看板列', icon: 'plus', type: 'action'},
        {text: '生成本周项目周会提纲', icon: 'clipboard', type: 'sync'},
        {text: '找出最久未更新项目', icon: 'alert', type: 'review'},
    ],
    projectDetail: [
        {text: '项目未完成任务清单', icon: 'list', type: 'query'},
        {text: '项目逾期任务与原因概览', icon: 'alert', type: 'review'},
        {text: '查看项目看板列配置', icon: 'list', type: 'query'},
        {text: '成员负载与分配建议', icon: 'chart', type: 'review'},
        {text: '创建任务并指派负责人', icon: 'plus', type: 'action'},
        {text: '把需求拆成可执行任务', icon: 'edit', type: 'action'},
        {text: '汇总项目风险与阻塞项', icon: 'alert', type: 'review'},
        {text: '生成本周项目推进简报', icon: 'document', type: 'sync'},
        {text: '搜索项目相关资料', icon: 'search', type: 'query'},
        {text: '查看项目成员列表与角色', icon: 'user', type: 'query'},
        {text: '本项目本周到期任务', icon: 'calendar', type: 'query'},
        {text: '本项目缺负责人任务', icon: 'user', type: 'review'},
        {text: '本项目无截止任务', icon: 'clock', type: 'review'},
        {text: '按看板列统计任务量', icon: 'chart', type: 'review'},
        {text: '按成员统计任务负载', icon: 'chart', type: 'review'},
        {text: '优化项目描述与目标', icon: 'edit', type: 'action'},
        {text: '生成项目风险提醒文案', icon: 'message', type: 'sync'},
        {text: '把逾期任务整理成跟进清单', icon: 'clipboard', type: 'action'},
        {text: '生成项目周会同步稿', icon: 'clipboard', type: 'sync'},
    ],
    messengerList: [
        {text: '按名称找对话', icon: 'search', type: 'query'},
        {text: '按名字/邮箱找人', icon: 'user', type: 'query'},
        {text: '给 (*) 发送一条消息', icon: 'send', type: 'action', arg: 'user', fallback: '给某人发送一条消息'},
        {text: '搜索关键词消息', icon: 'search', type: 'query'},
        {text: '生成礼貌催办话术', icon: 'edit', type: 'sync'},
        {text: '生成进度同步文案', icon: 'document', type: 'sync'},
        {text: '回顾与 (*) 最近对话要点', icon: 'clipboard', type: 'review', arg: 'user'},
        {text: '把与 (*) 聊天整理成待办', icon: 'clipboard', type: 'action', arg: 'user'},
        {text: '给 (*) 写确认口径', icon: 'message', type: 'sync', arg: 'user'},
        {text: '给 (*) 写催办消息（委婉版）', icon: 'edit', type: 'sync', arg: 'user'},
        {text: '给「(*)」发进度同步', icon: 'send', type: 'sync', arg: 'group'},
        {text: '搜索会议纪要消息', icon: 'search', type: 'query'},
        {text: '搜索待办相关消息', icon: 'search', type: 'query'},
        {text: '整理最近沟通待办', icon: 'clipboard', type: 'review'},
    ],
    messengerDialog: [
        {text: '总结近期对话要点与结论', icon: 'document', type: 'review'},
        {text: '提取对话待办并建任务', icon: 'task', type: 'action'},
        {text: '列出对话里的文件与链接', icon: 'link', type: 'query'},
        {text: '搜索对话关键词并摘要', icon: 'search', type: 'query'},
        {text: '给我三种推进回复版本', icon: 'message', type: 'sync'},
        {text: '生成会议纪要（可直接发）', icon: 'clipboard', type: 'sync'},
        {text: '列出本对话待办（TODO）', icon: 'clipboard', type: 'query'},
        {text: '列出本对话文件（File）', icon: 'folder', type: 'query'},
        {text: '列出本对话会议纪要', icon: 'clipboard', type: 'review'},
        {text: '把行动清单发到对话', icon: 'send', type: 'sync'},
        {text: '生成待确认问题清单', icon: 'alert', type: 'sync'},
        {text: '识别未决问题并给推进话术', icon: 'message', type: 'sync'},
        {text: '把待办建任务并建议负责人', icon: 'task', type: 'action'},
        {text: '回顾本对话关键决定', icon: 'clipboard', type: 'review'},
    ],
    calendar: [
        {text: '今天到期任务清单', icon: 'calendar', type: 'query'},
        {text: '本周到期任务清单', icon: 'list', type: 'query'},
        {text: '下周任务安排建议', icon: 'clock', type: 'action'},
        {text: '截止日期冲突排查', icon: 'alert', type: 'review'},
        {text: '逾期任务怎么重排期', icon: 'calendar', type: 'action'},
        {text: '未来两周风险预警点', icon: 'alert', type: 'review'},
        {text: '生成下周工作计划草案', icon: 'document', type: 'sync'},
        {text: '本月任务概览（到期/完成）', icon: 'chart', type: 'review'},
        {text: '未来30天到期任务', icon: 'calendar', type: 'query'},
        {text: '本周每天该做什么（时间块）', icon: 'clock', type: 'action'},
        {text: '找出同一天任务过多的日期', icon: 'alert', type: 'review'},
        {text: '生成周计划同步给团队', icon: 'send', type: 'sync'},
        {text: '搜索“下周”相关任务消息', icon: 'search', type: 'query'},
    ],
    file: [
        {text: '搜索文件（名称/关键词）', icon: 'search', type: 'query'},
        {text: '查看共享文件列表', icon: 'folder', type: 'query'},
        {text: '查找「(*)」的附件', icon: 'task', type: 'query', arg: 'task', fallback: '查找某个任务的附件'},
        {text: '阅读文件并总结要点', icon: 'document', type: 'review'},
        {text: '从文件提取行动项清单', icon: 'clipboard', type: 'action'},
        {text: '生成文件转发说明文案', icon: 'send', type: 'sync'},
        {text: '搜索项目相关资料', icon: 'search', type: 'query'},
        {text: '搜索“需求/PRD/方案”文件', icon: 'search', type: 'query'},
        {text: '搜索“会议纪要/复盘”文件', icon: 'search', type: 'query'},
        {text: '对比两份相似文件差异', icon: 'document', type: 'review'},
        {text: '把文件要点写成任务描述', icon: 'edit', type: 'action'},
        {text: '从文件提取风险与待确认点', icon: 'alert', type: 'review'},
        {text: '找与「(*)」相关的文件', icon: 'search', type: 'query', arg: 'task'},
    ],
    singleTask: [
        {text: '补全任务信息与验收标准', icon: 'edit', type: 'action'},
        {text: '把任务拆成子任务清单', icon: 'list', type: 'action'},
        {text: '立刻添加一个子任务', icon: 'plus', type: 'action'},
        {text: '调整负责人/协助人', icon: 'user', type: 'action'},
        {text: '修改开始与截止时间', icon: 'clock', type: 'action'},
        {text: '把任务移动到看板列', icon: 'list', type: 'action'},
        {text: '将任务标记为完成', icon: 'check', type: 'action'},
        {text: '生成任务进展同步文案', icon: 'message', type: 'sync'},
        {text: '查看这个任务的附件列表', icon: 'folder', type: 'query'},
        {text: '查看子任务进度与完成率', icon: 'chart', type: 'review'},
        {text: '撤销已完成状态', icon: 'alert', type: 'action'},
        {text: '整理任务描述为要点版', icon: 'clipboard', type: 'review'},
        {text: '生成验收检查清单', icon: 'check', type: 'review'},
        {text: '基于任务写一条催办消息', icon: 'send', type: 'sync'},
        {text: '搜索与该任务相关资料', icon: 'search', type: 'query'},
    ],
    singleDialog: [
        {text: '总结对话重点与待办', icon: 'document', type: 'review'},
        {text: '提取待办并创建任务', icon: 'task', type: 'action'},
        {text: '列出对话中的文件', icon: 'folder', type: 'query'},
        {text: '帮我写推进回复', icon: 'message', type: 'sync'},
        {text: '生成对话纪要摘要', icon: 'clipboard', type: 'sync'},
        {text: '搜索对话关键词并结论', icon: 'search', type: 'query'},
        {text: '列出本对话待办（TODO）', icon: 'clipboard', type: 'query'},
        {text: '列出本对话会议纪要', icon: 'clipboard', type: 'review'},
        {text: '把行动清单发到对话', icon: 'send', type: 'sync'},
        {text: '生成待确认问题清单', icon: 'alert', type: 'sync'},
        {text: '把待办建任务并建议负责人', icon: 'task', type: 'action'},
    ],
    singleFile: [
        {text: '总结文件要点与结论', icon: 'document', type: 'review'},
        {text: '从文件提取任务清单', icon: 'task', type: 'action'},
        {text: '生成文件分享说明', icon: 'send', type: 'sync'},
        {text: '搜索相似文件并对比', icon: 'search', type: 'review'},
        {text: '查找关联的任务/项目', icon: 'list', type: 'query'},
        {text: '列出需要确认的问题', icon: 'alert', type: 'review'},
        {text: '查看文件详情（大小/来源）', icon: 'document', type: 'query'},
        {text: '提取关键段落摘要', icon: 'clipboard', type: 'review'},
        {text: '从文件提取风险与待确认点', icon: 'alert', type: 'review'},
        {text: '把文件内容写成汇报素材', icon: 'document', type: 'sync'},
        {text: '搜索与该文件相关的消息', icon: 'search', type: 'query'},
    ],
    singleFileTask: [
        {text: '查看该任务全部附件', icon: 'folder', type: 'query'},
        {text: '总结附件要点与风险', icon: 'document', type: 'review'},
        {text: '从附件提取行动项', icon: 'clipboard', type: 'action'},
        {text: '用附件内容完善任务描述', icon: 'edit', type: 'action'},
        {text: '生成验收检查清单', icon: 'check', type: 'review'},
        {text: '基于附件拆分子任务', icon: 'plus', type: 'action'},
        {text: '把附件摘要写入任务描述', icon: 'edit', type: 'action'},
        {text: '附件内容生成子任务并排序', icon: 'list', type: 'action'},
        {text: '从附件生成验收标准草稿', icon: 'check', type: 'review'},
        {text: '基于附件列出疑问清单', icon: 'alert', type: 'review'},
        {text: '把附件要点写成同步文案', icon: 'send', type: 'sync'},
    ],
    reportEdit: [
        {text: '基于本周任务生成周报', icon: 'document', type: 'sync'},
        {text: '基于今天任务生成日报', icon: 'calendar', type: 'sync'},
        {text: '查看我上周的汇报', icon: 'search', type: 'query'},
        {text: '汇总本周已完成事项', icon: 'check', type: 'review'},
        {text: '汇总本周未完成与原因', icon: 'alert', type: 'review'},
        {text: '补充风险与需要支持', icon: 'alert', type: 'sync'},
        {text: '生成下周计划与重点', icon: 'list', type: 'sync'},
        {text: '润色为更专业表达', icon: 'edit', type: 'action'},
        {text: '提交汇报给指定同事', icon: 'send', type: 'action'},
        {text: '查看我最近的周报列表', icon: 'search', type: 'query'},
        {text: '查看我最近的日报列表', icon: 'search', type: 'query'},
        {text: '生成管理层版本周报', icon: 'document', type: 'sync'},
        {text: '提炼本周亮点成果（可量化）', icon: 'clipboard', type: 'review'},
        {text: '本周最大风险与应对动作', icon: 'alert', type: 'review'},
        {text: '把周报改写成群发版本', icon: 'message', type: 'sync'},
        {text: '提交前检查结构与重点', icon: 'clipboard', type: 'review'},
        {text: '自动补未完成原因与计划', icon: 'edit', type: 'sync'},
        {text: '生成需要协助事项清单', icon: 'user', type: 'sync'},
    ],
    reportDetail: [
        {text: '总结这份汇报关键点', icon: 'document', type: 'review'},
        {text: '提取汇报里的待办事项', icon: 'clipboard', type: 'action'},
        {text: '找出汇报提到的任务', icon: 'task', type: 'query'},
        {text: '生成一条回复评论文案', icon: 'message', type: 'sync'},
        {text: '标记为已读', icon: 'check', type: 'action'},
        {text: '标记为未读', icon: 'alert', type: 'action'},
        {text: '查看TA的其他汇报', icon: 'list', type: 'query'},
        {text: '把汇报整理成跟进清单', icon: 'clipboard', type: 'action'},
        {text: '生成需要追问的5个问题', icon: 'alert', type: 'sync'},
        {text: '把待办转成任务并建议负责人', icon: 'task', type: 'action'},
        {text: '总结风险点并给出建议', icon: 'alert', type: 'review'},
        {text: '查看对方本周/上周汇报', icon: 'search', type: 'query'},
        {text: '查找汇报相关任务详情', icon: 'search', type: 'query'},
    ],
    default: [
        {text: '我有哪些未完成任务？', icon: 'task', type: 'query'},
        {text: '全局智能搜索（任务/项目/文件）', icon: 'search', type: 'query'},
        {text: '帮我创建一个任务', icon: 'plus', type: 'action'},
        {text: '查看我的项目列表', icon: 'folder', type: 'query'},
        {text: '帮我写一份工作汇报', icon: 'document', type: 'sync'},
        {text: '给 (*) 发消息并说明背景', icon: 'send', type: 'sync', arg: 'user', fallback: '给某人发消息并说明背景'},
        {text: '查看未读的工作汇报', icon: 'alert', type: 'query'},
        {text: '一键标记未读为已读', icon: 'check', type: 'action'},
        {text: '搜索"风险/延期/阻塞"内容', icon: 'search', type: 'query'},
        {text: '创建项目并设置看板列', icon: 'plus', type: 'action'},
        {text: '把一个想法拆成任务计划', icon: 'edit', type: 'action'},
        {text: '找出我最该先做的3件事', icon: 'flag', type: 'review'},
        {text: '给 (*) 写3个消息版本', icon: 'message', type: 'sync', arg: 'user', fallback: '给某人写3个消息版本'},
    ],
} satisfies Record<string, PromptDef[]>

function pick<T>(list: readonly T[]): T | undefined {
    return list[Math.floor(Math.random() * list.length)]
}

function shuffle<T>(list: readonly T[]): T[] {
    const result = [...list]
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[result[i], result[j]] = [result[j]!, result[i]!]
    }
    return result
}

/** 选出 count 条：置顶的优先，再每种没出现过的类型各取一条，不够随机补齐 */
export function selectPrompts<T extends {pin?: boolean, type: string}>(prompts: readonly T[], count: number): T[] {
    if (prompts.length <= count) {
        return shuffle(prompts)
    }
    const selected = shuffle(prompts.filter(prompt => prompt.pin)).slice(0, count)
    const types = new Set(selected.map(prompt => prompt.type))
    const rest = prompts.filter(prompt => !prompt.pin)
    for (const type of shuffle([...new Set(rest.map(prompt => prompt.type))])) {
        if (selected.length >= count) {
            break
        }
        if (!types.has(type)) {
            const item = pick(rest.filter(prompt => prompt.type === type))
            if (item) {
                selected.push(item)
                types.add(type)
            }
        }
    }
    const left = shuffle(rest.filter(prompt => !selected.includes(prompt)))
    return selected.concat(left.slice(0, count - selected.length))
}

/** 当前页面的场景（与页面上下文同样的优先顺序：任务弹窗、会话弹窗、路由） */
export function promptSceneOf(route: PageRoute): PromptScene {
    if (useTaskStore().viewing > 0) {
        return 'singleTask'
    }
    if (dialogModalOpen.value && currentDialog.id > 0) {
        return 'singleDialog'
    }
    return routeScene(route)
}

/** 只按路由判断的场景 */
export function routeScene(route: PageRoute): PromptScene {
    switch (route.name) {
        case 'manage-dashboard':
            return 'dashboard'
        case 'manage-project':
            return Number(route.params['projectId']) > 0 ? 'projectDetail' : 'projectList'
        case 'manage-messenger':
            return currentDialog.id > 0 ? 'messengerDialog' : 'messengerList'
        case 'manage-dialog':
            return 'messengerDialog'
        case 'manage-calendar':
            return 'calendar'
        case 'manage-file':
            return 'file'
        case 'single-task':
        case 'single-task-content':
            return 'singleTask'
        case 'single-dialog':
            return 'singleDialog'
        case 'single-file':
            return 'singleFile'
        case 'single-file-task':
            return 'singleFileTask'
        case 'single-report-edit':
            return 'reportEdit'
        case 'single-report-detail':
            return 'reportDetail'
    }
    return 'default'
}

/** 填入的数据（每次随机取一个任务名、私聊对象、群组名） */
function promptArgs(): Record<PromptArg, string> {
    const dashboard = useTaskStore().dashboard
    const dialogs = useDialogStore().visible
    return {
        overdue: dashboard.counts.overdue > 0 ? String(dashboard.counts.overdue) : '',
        today: dashboard.counts.today > 0 ? '1' : '',
        task: pick(dashboard.today.filter(task => task.name))?.name ?? '',
        user: pick(dialogs.filter(dialog => dialog.type === 'user' && dialog.name && !dialog.bot))?.name ?? '',
        group: pick(dialogs.filter(dialog => dialog.type === 'group' && dialog.name))?.name ?? '',
    }
}

/** 这个场景随机显示的 3–6 条提示 */
export function welcomePrompts(scene: PromptScene): WelcomePrompt[] {
    const args = promptArgs()
    const prompts: PromptDef[] = []
    for (const prompt of SCENES[scene] as PromptDef[]) {
        if (!prompt.arg || args[prompt.arg]) {
            prompts.push(prompt)
        } else if (prompt.fallback) {
            prompts.push({...prompt, text: prompt.fallback, arg: undefined})
        }
    }
    const count = 3 + Math.floor(Math.random() * 4)
    return selectPrompts(prompts, count).map(prompt => ({
        text: prompt.arg && prompt.arg !== 'today' ? $L(prompt.text, args[prompt.arg]) : $L(prompt.text),
        icon: PROMPT_ICONS[prompt.icon],
        iconName: prompt.icon,
    }))
}

/** 测试用：全部文案 */
export const PROMPT_SCENES: Readonly<Record<PromptScene, readonly PromptDef[]>> = SCENES
