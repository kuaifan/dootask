/**
 * 新建任务的 AI 生成：标题、详细说明（Markdown）、子任务
 * - 发给模型的消息：系统提示（带语言策略）→ 背景（当前填写的内容、套用的模板、负责人 / 时间 / 优先级、所属项目和列表、已有子任务）→ 用户这轮的输入
 * - 回复是 JSON {title, content, subtasks}；展示时转成"## 标题 + 说明 + 编号子任务"
 */
import {firstText, hasUserInput, htmlPlainText, parseJsonOutput, partialList, partialString, withLanguagePreference, type AiMessage} from '@/ai/assistant'

const TASK_PROMPT = `你是一个专业的任务管理专家，擅长将想法和需求转化为清晰、可执行的项目任务。

任务生成要求：
1. 根据输入内容分析并生成合适的任务标题和详细描述
2. 标题要简洁明了，准确概括任务核心目标，长度控制在8-30个字符
3. 描述需覆盖任务背景、具体要求、交付标准、风险提示等关键信息
4. 描述内容使用Markdown格式，合理组织标题、列表、加粗等结构
5. 内容需适配项目管理系统，表述专业、逻辑清晰，并与用户输入语言保持一致
6. 根据任务复杂度灵活调整描述长度，简单任务保持简洁，复杂任务可适当展开
7. 当任务具有多个执行步骤、阶段或协作角色时，请拆解出 2-6 个关键子任务；如无必要，可返回空数组
8. 子任务应聚焦单一可执行动作，名称控制在8-30个字符内，避免重复和含糊表述

返回格式要求：
必须严格按照以下 JSON 结构返回，禁止输出额外文字或 Markdown 代码块标记；即使某项为空，也保留对应字段：
{
    "title": "任务标题",
    "content": "任务的详细描述内容，使用Markdown格式，根据实际情况组织结构",
    "subtasks": [
        "子任务名称1",
        "子任务名称2"
    ]
}

内容格式建议（非强制）：
- 可以使用标题、列表、加粗等Markdown格式
- 可以包含任务背景、具体要求、验收标准等部分
- 根据任务性质灵活组织内容结构
- 仅在确有必要时生成子任务，并确保每个子任务都是独立、可执行、便于追踪的动作
- 若用户明确要求简洁或简单，保持描述紧凑，避免添加冗余段落或重复信息

上下文信息处理指南：
- 如果已有标题和内容，优先考虑优化改进而非完全重写
- 如果使用了任务模板，严格按照模板的结构和格式要求生成
- 如果已设置负责人或时间计划，在任务描述中体现相关要求
- 根据优先级等级调整任务的紧急程度和详细程度

注意事项：
- 标题要体现任务的核心动作和目标
- 描述要包含足够的细节让执行者理解任务
- 如果涉及技术开发，要明确技术要求和实现方案
- 如果涉及设计，要说明设计要求和期望效果
- 如果涉及测试，要明确测试范围和验收标准`

const SUBTASK_MAX = 8

export interface TaskDraft {
    name: string
    /** 详细描述（HTML） */
    content: string
    template: {name: string, content: string} | null
    hasOwner: boolean
    hasTimes: boolean
    priorityName: string
    projectName: string
    columnName: string
    subtasks: string[]
}

/** 背景 */
export function taskBackground(draft: TaskDraft): string {
    const lines: string[] = []
    const name = draft.name.trim()
    const content = htmlPlainText(draft.content, 2000)
    if (name || content) {
        lines.push('## 当前任务信息')
        if (name) {
            lines.push(`当前标题：${name}`)
        }
        if (content) {
            lines.push(`当前内容：${content}`)
        }
        lines.push('请在此基础上优化改进，而不是完全重写。')
    }
    if (draft.template) {
        const templateName = draft.template.name.trim()
        const templateContent = htmlPlainText(draft.template.content, 1200)
        lines.push('## 任务模板要求')
        if (templateName) {
            lines.push(`模板名称：${templateName}`)
        }
        if (templateContent) {
            lines.push(`模板内容结构：${templateContent}`)
        }
        lines.push('请严格按照此模板的结构和格式要求生成内容。')
    }
    const status = [
        draft.hasOwner && '已设置负责人',
        draft.hasTimes && '已设置计划时间',
        draft.priorityName.trim() && `优先级：${draft.priorityName.trim()}`,
    ].filter(Boolean)
    if (status.length > 0) {
        lines.push('## 任务状态', status.join('，'), '请在任务描述中体现相应的要求和约束。')
    }
    if (draft.projectName || draft.columnName) {
        lines.push('## 所属项目')
        if (draft.projectName) {
            lines.push(`项目：${draft.projectName}`)
        }
        if (draft.columnName) {
            lines.push(`任务列表：${draft.columnName}`)
        }
    }
    const subtasks = draft.subtasks.map(item => item.trim()).filter(Boolean).slice(0, SUBTASK_MAX)
    if (subtasks.length > 0) {
        lines.push('## 当前子任务', ...subtasks.map((item, index) => `${index + 1}. ${item}`))
    }
    return lines.join('\n').trim()
}

export function taskMessages(background: string, context: AiMessage[]): AiMessage[] {
    const messages: AiMessage[] = [['system', withLanguagePreference(TASK_PROMPT)]]
    if (background) {
        let text = `以下是已有的上下文信息，可辅助你理解：\n${background}`
        if (hasUserInput(context)) {
            text += '\n----\n请根据以上信息，结合以下用户输入的内容生成项目任务：++++'
        }
        messages.push(['human', text])
    }
    return [...messages, ...context]
}

export interface TaskOutput {
    title: string
    /** Markdown */
    description: string
    subtasks: string[]
}

/** 子任务：数组里的对象取 title / name / task / content；字符串按换行、分号拆；去掉编号和项目符号，去重，最多 8 个 */
function subtaskList(value: unknown): string[] {
    let raw: string[] = []
    if (Array.isArray(value)) {
        raw = value.map(item => {
            if (item && typeof item === 'object') {
                const record = item as Record<string, unknown>
                return firstText(record['title'], record['name'], record['task'], record['content'])
            }
            return typeof item === 'string' ? item : ''
        })
    } else if (typeof value === 'string') {
        raw = value.split(/[\n\r;；]+/)
    }
    const cleaned = raw.map(item => item.replace(/^[\d.-]*\s*/, '').replace(/^[•*-]\s*/, '').trim()).filter(Boolean)
    return [...new Set(cleaned)].slice(0, SUBTASK_MAX)
}

/** 解析回复；三项都没有时为 null */
export function parseTaskOutput(content: string): TaskOutput | null {
    const payload = parseJsonOutput(content)
    if (!payload) {
        return null
    }
    const title = firstText(payload['title'], payload['name'], payload['task_title'])
    const description = firstText(payload['description_markdown'], payload['description'], payload['content_markdown'], payload['content'], payload['body'], payload['detail'])
    const subtasks = subtaskList(payload['subtasks'] ?? payload['tasks'] ?? payload['checklist'] ?? payload['steps'])
    return title || description || subtasks.length > 0 ? {title, description, subtasks} : null
}

/** 展示文本；解析不了按原文 */
export function renderTaskOutput(content: string): string {
    const parsed = parseTaskOutput(content)
    if (!parsed) {
        return content
    }
    const blocks: string[] = []
    if (parsed.title) {
        blocks.push(`## ${parsed.title}`)
    }
    if (parsed.description) {
        blocks.push(parsed.description)
    }
    if (parsed.subtasks.length > 0) {
        blocks.push(parsed.subtasks.map((item, index) => `${index + 1}. ${item}`).join('\n'))
    }
    return blocks.join('\n\n').trim() || content
}

/** 生成中的回复（JSON 还没写完）：读出已经写出来的标题、说明与子任务，给边生成边预览用 */
export function partialTaskOutput(raw: string): TaskOutput {
    return {
        title: partialString(raw, 'title') ?? '',
        description: partialString(raw, 'content') ?? '',
        subtasks: subtaskList(partialList(raw, 'subtasks')),
    }
}
