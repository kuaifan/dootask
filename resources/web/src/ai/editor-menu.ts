/**
 * 非 Office 文档编辑器（富文本、Markdown、代码/纯文本、思维导图、流程图）的统一右键「AI」快捷菜单与选区浮动快捷栏
 * - 仅在 AI 助手可见时展示（useMicroAppStore().assistantVisible）
 * - 点击「用 AI 处理选区 / 问 AI」只打开浮窗并聚焦输入框（已自动附带当前选区）；其余一键动作自动提交
 */
import {Sparkles} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {runCommand} from '@/shell/commands'
import type {DropdownOption} from '@/ui/dropdown'
import type {SelectionAiAction} from './SelectionAiBar.vue'
import {notifyEditorSelectionChange} from './editor-bridge'

export type AiEditorMenuKind = 'rich' | 'markdown' | 'code' | 'mind' | 'drawio'

export interface AiEditorMenuOptions {
    readonly?: boolean
    hasSelection?: boolean
}

interface ActionSpec {
    id: string
    label: string
    write?: boolean
    divided?: boolean
    autoSend: boolean
    prompt: (hasSelection: boolean) => string
}

function specsFor(kind: AiEditorMenuKind, hasSelection: boolean): ActionSpec[] {
    const askLabel = hasSelection ? $L('用 AI 处理选区') : $L('问 AI')
    if (kind === 'rich') {
        return [
            {
                id: 'ai:ask',
                label: askLabel,
                autoSend: false,
                prompt: () => '',
            },
            {
                id: 'ai:polish',
                label: $L('润色改写'),
                write: true,
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请润色改写当前选中的内容，使其更专业、清晰流畅，并用 doo page apply-draft（--mode replace_selection --review）在编辑器内展示红绿 Diff 审阅。'
                    : '请润色优化当前文档正文，并用 doo page apply-draft（--review）在编辑器内展示红绿 Diff 审阅。',
            },
            {
                id: 'ai:shorten',
                label: $L('精简提炼'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请精简提炼当前选中的内容，保留关键信息去掉冗余表述，并用 doo page apply-draft（--mode replace_selection --review）在编辑器内展示红绿 Diff 审阅。'
                    : '请精简提炼当前文档正文，并用 doo page apply-draft（--review）在编辑器内展示红绿 Diff 审阅。',
            },
            {
                id: 'ai:expand',
                label: $L('扩写补充'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请基于当前选中的内容进行专业扩写与细节补充，并用 doo page apply-draft（--mode replace_selection --review）在编辑器内展示红绿 Diff 审阅。'
                    : '请基于当前文档内容进行细节补充与完善，并用 doo page apply-draft（--review）在编辑器内展示红绿 Diff 审阅。',
            },
            {
                id: 'ai:translate',
                label: $L('翻译'),
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请把当前选中的内容做中英互译（中文译成地道英文，英文译成自然简体中文），并给出清晰译文。'
                    : '请把当前文档内容做中英互译（中文译成地道英文，英文译成自然简体中文），并给出清晰译文。',
            },
            {
                id: 'ai:summarize',
                label: $L('总结内容'),
                autoSend: true,
                prompt: sel => sel
                    ? '请总结当前选中的内容，提炼核心要点与结论。'
                    : '请阅读并总结当前文档的核心内容、关键要点与待办事项。',
            },
        ]
    }
    if (kind === 'markdown') {
        return [
            {
                id: 'ai:ask',
                label: askLabel,
                autoSend: false,
                prompt: () => '',
            },
            {
                id: 'ai:polish',
                label: $L('润色改写'),
                write: true,
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请润色改写当前选中的 Markdown 内容，保持 Markdown 格式规范，并通过 doo page apply-draft（--mode replace_selection）应用到选区。'
                    : '请润色优化当前 Markdown 文档，保持清晰结构。',
            },
            {
                id: 'ai:shorten',
                label: $L('精简提炼'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请精简提炼当前选中的 Markdown 内容，并通过 doo page apply-draft（--mode replace_selection）替换选区。'
                    : '请精简提炼当前 Markdown 文档的冗余表述。',
            },
            {
                id: 'ai:structure',
                label: $L('整理结构'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请将当前选中的 Markdown 内容重新梳理成层级清晰、排版美观的 Markdown（标题、列表或表格），并用 doo page apply-draft（--mode replace_selection）写回。'
                    : '请梳理优化当前 Markdown 文档的章节结构与排版格式。',
            },
            {
                id: 'ai:translate',
                label: $L('翻译'),
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请把当前选中的 Markdown 内容做中英互译（保留 Markdown 语法格式）。'
                    : '请把当前 Markdown 文档做中英互译（保留 Markdown 语法格式）。',
            },
            {
                id: 'ai:summarize',
                label: $L('总结内容'),
                autoSend: true,
                prompt: sel => sel
                    ? '请总结当前选中的 Markdown 内容，列出关键要点。'
                    : '请阅读并总结当前 Markdown 文档的核心要点。',
            },
        ]
    }
    if (kind === 'mind') {
        return [
            {
                id: 'ai:ask',
                label: askLabel,
                autoSend: false,
                prompt: () => '',
            },
            {
                id: 'ai:mind-expand',
                label: $L('扩展子节点'),
                write: true,
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请基于当前选中的思维导图节点，头脑风暴并补充 3~5 个合理的子节点分支，并直接更新思维导图。'
                    : '请基于当前思维导图主题与结构，补充完善缺失的关键分支与子节点，并直接更新思维导图。',
            },
            {
                id: 'ai:mind-structure',
                label: $L('整理结构'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请优化当前选中思维导图分支的层级结构、归类逻辑与节点文案，使其更清晰规范，并直接更新思维导图。'
                    : '请全面梳理优化当前思维导图的整体层级结构与节点文案，并直接更新思维导图。',
            },
            {
                id: 'ai:mind-shorten',
                label: $L('精简提炼'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请精简提炼当前选中思维导图节点的文字表述，去掉冗余修饰保留核心关键词，并直接更新思维导图。'
                    : '请精简提炼当前思维导图各节点的文字表述，使其简洁有力，并直接更新思维导图。',
            },
            {
                id: 'ai:mind-summarize',
                label: $L('总结内容'),
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请结合当前思维导图上下文，总结当前选中节点及子分支的核心要点与执行建议。'
                    : '请阅读当前思维导图，总结整体框架、核心要点与待推进事项。',
            },
            {
                id: 'ai:mind-translate',
                label: $L('翻译'),
                autoSend: true,
                prompt: sel => sel
                    ? '请将当前选中的思维导图节点及子分支做中英互译（中文译成地道英文，英文译成自然简体中文）。'
                    : '请将当前思维导图的核心节点做中英互译对照。',
            },
        ]
    }
    if (kind === 'drawio') {
        return [
            {
                id: 'ai:ask',
                label: askLabel,
                autoSend: false,
                prompt: () => '',
            },
            {
                id: 'ai:drawio-explain',
                label: $L('解释流程'),
                divided: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请结合当前流程图上下文，详细解释所选中节点/连线的业务含义与上下游关系。'
                    : '请阅读当前流程图，梳理并解释整体业务流程、关键分支与角色职责。',
            },
            {
                id: 'ai:drawio-expand',
                label: $L('扩展分支'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请基于当前选中的流程图节点，补充合理的下游步骤、异常分支与连线，并直接更新流程图。'
                    : '请基于当前流程图，补充完善缺失的关键步骤、异常分支与连线，并直接更新流程图。',
            },
            {
                id: 'ai:drawio-polish',
                label: $L('优化文案'),
                write: true,
                autoSend: true,
                prompt: sel => sel
                    ? '请优化当前选中流程图节点的文案表述，使其更简洁专业，并直接更新流程图。'
                    : '请优化当前流程图各节点的文案表述与整体结构层次，并直接更新流程图。',
            },
            {
                id: 'ai:drawio-review',
                label: $L('排查隐患'),
                divided: true,
                autoSend: true,
                prompt: () => '请审阅当前流程图，指出可能遗漏的异常分支、审批回退路径、死循环或边界条件，并给出优化建议。',
            },
        ]
    }
    return [
        {
            id: 'ai:ask',
            label: askLabel,
            autoSend: false,
            prompt: () => '',
        },
        {
            id: 'ai:explain',
            label: $L('解释代码'),
            divided: true,
            autoSend: true,
            prompt: sel => sel
                ? '请详细解释当前选中的代码逻辑、关键实现与潜在边界情况。'
                : '请阅读当前代码文件，解释其整体职责、核心流程与关键实现。',
        },
        {
            id: 'ai:fix',
            label: $L('排查修复 Bug'),
            write: true,
            autoSend: true,
            prompt: sel => sel
                ? '请排查当前选中代码中的潜在 Bug 或边界隐患，给出说明并在确认有明确问题时提供修复方案。'
                : '请排查当前代码文件中的潜在 Bug、性能或安全隐患，并给出修复建议。',
        },
        {
            id: 'ai:refactor',
            label: $L('重构优化'),
            write: true,
            autoSend: true,
            prompt: sel => sel
                ? '请重构优化当前选中的代码，提升可读性与健壮性，并通过 doo page apply-draft（--mode replace_selection）写回选区。'
                : '请审查当前代码文件并给出重构优化方案。',
        },
        {
            id: 'ai:comment',
            label: $L('补充注释'),
            write: true,
            autoSend: true,
            prompt: sel => sel
                ? '请为当前选中的代码补充简洁清晰的中文注释，并通过 doo page apply-draft（--mode replace_selection）写回选区。'
                : '请为当前代码文件的关键函数与复杂逻辑补充简洁清晰的中文注释。',
        },
    ]
}

/** 构造「AI」右键子菜单项；AI 助手不可见时返回 null */
export function aiEditorMenuItem(kind: AiEditorMenuKind, options: AiEditorMenuOptions = {}): DropdownOption | null {
    if (!useMicroAppStore().assistantVisible) {
        return null
    }
    const specs = specsFor(kind, !!options.hasSelection)
    return {
        label: 'AI',
        icon: Sparkles,
        children: specs.map(spec => ({
            label: spec.label,
            command: spec.id,
            disabled: spec.write && !!options.readonly,
            divided: spec.divided,
        })),
    }
}

/** 处理右键「AI」菜单命令；命中返回 true */
export function runAiEditorMenuCommand(command: string, kind: AiEditorMenuKind, options: AiEditorMenuOptions = {}): boolean {
    if (!command.startsWith('ai:')) {
        return false
    }
    const hasSelection = !!options.hasSelection
    const spec = specsFor(kind, hasSelection).find(item => item.id === command)
    if (!spec) {
        return false
    }
    notifyEditorSelectionChange()
    const prompt = spec.prompt(hasSelection)
    runCommand('ai.open', {
        prompt: prompt || undefined,
        send: !!prompt && spec.autoSend,
    })
    return true
}

const FLOAT_BAR_ACTION_IDS: Record<AiEditorMenuKind, readonly string[]> = {
    rich: ['ai:ask', 'ai:polish', 'ai:shorten', 'ai:expand', 'ai:translate'],
    markdown: ['ai:ask', 'ai:polish', 'ai:shorten', 'ai:structure', 'ai:translate'],
    code: ['ai:ask', 'ai:explain', 'ai:fix', 'ai:refactor', 'ai:comment'],
    mind: ['ai:ask', 'ai:mind-expand', 'ai:mind-structure', 'ai:mind-shorten', 'ai:mind-summarize'],
    drawio: ['ai:ask', 'ai:drawio-explain', 'ai:drawio-expand', 'ai:drawio-polish', 'ai:drawio-review'],
}

/** 构造选区浮动 AI 快捷胶囊栏动作（复用右键菜单的提示词与只读权限约束） */
export function aiEditorFloatActions(kind: AiEditorMenuKind, options: {readonly?: boolean} = {}): SelectionAiAction[] {
    if (!useMicroAppStore().assistantVisible) {
        return []
    }
    const allowed = new Set(FLOAT_BAR_ACTION_IDS[kind])
    const specs = specsFor(kind, true).filter(spec => allowed.has(spec.id) && !(spec.write && options.readonly))
    return specs.map(spec => ({
        id: spec.id,
        label: spec.id === 'ai:ask' ? $L('问 AI') : spec.label,
        prompt: spec.prompt(true) || undefined,
        autoSend: spec.autoSend,
    }))
}

/** 执行选区浮动栏动作并打开 AI 助手 */
export function triggerSelectionAiAction(action: SelectionAiAction): void {
    if (!useMicroAppStore().assistantVisible) {
        return
    }
    notifyEditorSelectionChange()
    runCommand('ai.open', {
        prompt: action.prompt,
        send: Boolean(action.prompt) && action.autoSend === true,
    })
}
