/**
 * 新建项目的 AI 生成：项目名称 + 任务列表
 * - 发给模型的消息：系统提示（带语言策略）→ 背景（当前草稿 + 最多 6 个常用模板）→ 用户这轮的输入
 * - 回复是 JSON {name, columns}；展示时转成"## 名称 + 编号列表"
 */
import {firstText, hasUserInput, parseJsonOutput, partialList, partialString, textList, withLanguagePreference, type AiMessage} from '@/ai/assistant'

const PROJECT_PROMPT = `你是一名资深的项目规划顾问，帮助团队快速搭建符合需求的项目。

生成要求：
1. 产出一个简洁、有辨识度的项目名称（不超过18个汉字或36个字符）
2. 给出 3 - 8 个项目任务列表，用于看板列或阶段分组
3. 任务列表名称保持 4 - 12 个字符，聚焦阶段或责任划分，避免冗长描述
4. 结合用户描述的业务特征，必要时可包含里程碑或交付节点
5. 尽量参考上下文提供的现有内容或模板，不要与之完全重复

输出格式：
必须严格返回 JSON，禁止携带额外说明或 Markdown 代码块，结构如下：
{
    "name": "项目名称",
    "columns": ["列表1", "列表2", "列表3"]
}

校验标准：
- 列表名称应当互不重复且语义明确
- 若上下文包含已有名称或列表，请在此基础上迭代优化`

export interface ProjectDraft {
    name: string
    columns: string[]
}

/** 背景：当前草稿、常用模板示例 */
export function projectBackground(draft: ProjectDraft, templates: readonly {name: string, columns: string[]}[]): string {
    const lines: string[] = []
    const name = draft.name.trim()
    const columns = draft.columns.map(column => column.trim()).filter(Boolean)
    if (name || columns.length > 0) {
        lines.push('## 当前项目草稿')
        if (name) {
            lines.push(`已有名称：${name}`)
        }
        if (columns.length > 0) {
            lines.push(`现有任务列表：${columns.join('、')}`)
        }
        lines.push('请在此基础上进行优化和补充。')
    }
    const examples = templates
        .map(template => ({name: template.name.trim(), columns: template.columns.map(column => column.trim()).filter(Boolean)}))
        .filter(template => template.columns.length > 0)
        .slice(0, 6)
    if (examples.length > 0) {
        lines.push('## 常用模板示例')
        for (const example of examples) {
            lines.push(`- ${example.name ? `${example.name}：` : ''}${example.columns.join('、')}`)
        }
        lines.push('可以借鉴以上结构，但要结合用户需求生成更贴合的方案。')
    }
    return lines.join('\n').trim()
}

export function projectMessages(background: string, context: AiMessage[]): AiMessage[] {
    const messages: AiMessage[] = [['system', withLanguagePreference(PROJECT_PROMPT)]]
    if (background) {
        let text = `以下是可用的上下文，请据此生成项目：\n${background}`
        if (hasUserInput(context)) {
            text += '\n----\n请根据以上信息，结合以下用户输入的内容生成项目名称和任务列表：++++'
        }
        messages.push(['human', text])
    }
    return [...messages, ...context]
}

/** 解析回复；名称和列表都没有时为 null */
export function parseProjectOutput(content: string): ProjectDraft | null {
    const payload = parseJsonOutput(content)
    if (!payload) {
        return null
    }
    const name = firstText(payload['name'], payload['title'], payload['project_name'])
    const columns = textList(payload['columns'] ?? payload['lists'] ?? payload['stages'] ?? payload['columns_list'])
    return name || columns.length > 0 ? {name, columns} : null
}

/** 展示文本：## 名称 + 编号列表；解析不了按原文 */
export function renderProjectOutput(content: string): string {
    const parsed = parseProjectOutput(content)
    if (!parsed) {
        return content
    }
    const blocks: string[] = []
    if (parsed.name) {
        blocks.push(`## ${parsed.name}`)
    }
    if (parsed.columns.length > 0) {
        blocks.push(parsed.columns.map((column, index) => `${index + 1}. ${column}`).join('\n'))
    }
    return blocks.join('\n\n').trim() || content
}

/** 生成中的回复（JSON 还没写完）：读出已经写出来的名称与列表，给边生成边预览用 */
export function partialProjectOutput(raw: string): ProjectDraft {
    return {name: partialString(raw, 'name') ?? '', columns: textList(partialList(raw, 'columns'))}
}
