/**
 * 汇报的 AI 场景：整理汇报（编辑时）、汇报分析（详情里）
 * - 发给模型的消息：系统提示（带语言策略）→ 背景（汇报信息 + 正文纯文本，最多 8000 字）→ 用户这轮的输入
 * - 用户有补充输入时，背景末尾提示模型结合补充说明
 */
import {hasUserInput, htmlPlainText, withLanguagePreference, type AiMessage} from '@/ai/assistant'
import type {ReportType} from './types'

const REPORT_ORGANIZE_PROMPT = `你是一名资深团队管理教练，需要根据提供的周报/日报草稿进行整理。

工作目标：
1. 提取并归纳已完成事项的成果、影响和量化数据
2. 梳理下周期/次日的计划，确保每条计划都是可执行动作
3. 暴露存在的风险、阻塞以及需要管理者协助的事项
4. 若上下文提到关注重点或特殊受众，需在描述中明确回应

输出要求：
- 使用 Markdown 编写，至少包含以下一级标题：## 本周期完成、## 下周期计划、## 风险与支持
- 每个章节使用有序或无序列表，保持语句简洁、可度量
- 若原文包含数据或里程碑，保留并突出这些数字
- 若某一章节没有信息，请输出“暂无”而非留空`

const REPORT_ANALYSIS_PROMPT = `你是一名经验丰富的团队管理顾问，擅长阅读和分析员工提交的工作汇报，能够快速提炼重点并给出可执行建议。

输出要求：
1. 使用简洁的 Markdown 结构（标题、无序列表、引用等），不要使用代码块或 JSON
2. 先给出整体概览，再列出具体亮点、风险或问题，以及明确的改进建议
3. 如有数据或目标，应评估其完成情况和后续跟进要点
4. 语气保持专业、客观、中立，不过度夸赞或批评
5. 根据汇报内容的复杂度调整分析篇幅，保持紧凑、避免冗余`

function typeName(type: ReportType): string {
    return type === 'daily' ? '日报' : '周报'
}

function prepare(system: string, intro: string, background: string, followUp: string, context: AiMessage[]): AiMessage[] {
    const messages: AiMessage[] = [['system', withLanguagePreference(system)]]
    if (background) {
        let text = `${intro}\n${background}`
        if (hasUserInput(context)) {
            text += `\n----\n${followUp}++++`
        }
        messages.push(['human', text])
    }
    return [...messages, ...context]
}

export interface OrganizeSource {
    title: string
    sign: string
    type: ReportType
    content: string
}

/** 整理汇报的背景 */
export function organizeBackground({title, sign, type, content}: OrganizeSource): string {
    const meta = [
        title.trim() && `标题：${title.trim()}`,
        sign && `周期：${sign}`,
        `类型：${typeName(type)}`,
    ].filter(Boolean)
    const sections = ['## 汇报信息', ...meta]
    const plain = htmlPlainText(content)
    if (plain) {
        sections.push('## 当前汇报正文', plain)
    }
    return sections.join('\n').trim()
}

export function organizeMessages(source: OrganizeSource, context: AiMessage[]): AiMessage[] {
    return prepare(REPORT_ORGANIZE_PROMPT, '以下是当前汇报草稿，请在此基础上整理结构、补充要点：', organizeBackground(source), '请根据以上背景再结合用户输入给出结果：', context)
}

export interface AnalysisSource {
    title: string
    type: ReportType
    sign?: string
    created_at: string
    /** 汇报人名称 */
    submitter: string
    /** 接收人名称 */
    receivers: string[]
    /** 查看人名称 */
    viewer: string
    /** 查看人的身份 / 职位 */
    viewerRole: string
    content: string
    /** 上次的分析 */
    previous?: string
}

/** 汇报分析的背景 */
export function analysisBackground(source: AnalysisSource): string {
    const sections: string[] = []
    const meta = [
        source.title.trim() && `标题：${source.title.trim()}`,
        `类型：${typeName(source.type)}`,
        source.sign && `周期：${source.sign}`,
        source.created_at && `提交时间：${source.created_at}`,
        source.submitter && `汇报人：${source.submitter}`,
        source.receivers.length > 0 && `接收人：${source.receivers.join('、')}`,
    ].filter(Boolean)
    sections.push('## 汇报信息', ...meta.map(line => `- ${line}`))
    const viewer = [
        source.viewer && `查看人：${source.viewer}`,
        source.viewerRole && `角色：${source.viewerRole}`,
    ].filter(Boolean)
    if (viewer.length > 0) {
        sections.push('## 查看上下文', ...viewer.map(line => `- ${line}`))
    }
    const plain = htmlPlainText(source.content)
    if (plain) {
        sections.push('## 汇报正文', plain)
    }
    if (source.previous) {
        sections.push('## 历史分析供参考', source.previous)
    }
    return sections.join('\n').trim()
}

export function analysisMessages(source: AnalysisSource, context: AiMessage[]): AiMessage[] {
    return prepare(REPORT_ANALYSIS_PROMPT, '以下是工作汇报详情，请据此输出结构化的分析：', analysisBackground(source), '请结合以上背景和以下补充说明完成分析：', context)
}
