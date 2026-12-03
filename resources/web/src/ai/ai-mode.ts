/**
 * AI 员工私聊的权限模式：员工替你动手前要不要先问
 * - ro 只读：只查询；auto 自动：删除、代发消息、改其他应用数据前先问；full 完全允许：都不问
 * - 能选哪些由服务端按管理员设的最高允许给出；按私聊 + 成员记在服务端
 * - 切到完全允许前先确认一次
 */
import type {Component} from 'vue'
import {Eye, ShieldCheck, Zap} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'

export type AiMode = 'ro' | 'auto' | 'full'

export const AI_MODES: readonly AiMode[] = ['ro', 'auto', 'full']

export function isAiMode(value: unknown): value is AiMode {
    return AI_MODES.includes(value as AiMode)
}

/** 小卡片、选项、图标的配色：自动是常态用灰色，只读蓝、完全允许橙 */
export const AI_MODE_TONE: Record<AiMode, {text: string, icon: string}> = {
    ro: {text: 'text-info-text', icon: 'bg-info-soft text-info-text'},
    auto: {text: 'text-text-3', icon: 'bg-primary-soft text-primary-text'},
    full: {text: 'text-warning-text', icon: 'bg-warning-soft text-warning-text'},
}

export const AI_MODE_ICON: Record<AiMode, Component> = {ro: Eye, auto: ShieldCheck, full: Zap}

export function aiModeName(mode: AiMode): string {
    return {ro: $L('只读'), auto: $L('自动'), full: $L('完全允许')}[mode]
}

export function aiModeDesc(mode: AiMode): string {
    return {
        ro: $L('只查询，不改动任何内容，要做的事写成建议给你'),
        auto: $L('可以直接建任务、改字段、写汇报；删除、代你发消息、改其他应用的数据前先问你'),
        full: $L('所有操作直接执行，包括删除和代你发消息，不再询问'),
    }[mode]
}

/** 输入区的权限选择：current 当前模式，options 能选的（不超过管理员设的最高允许） */
export interface ModePicker {
    current: AiMode
    options: readonly AiMode[]
    select: (mode: AiMode) => void
}

/** 切到完全允许前确认 */
export function confirmFullMode(name: string): Promise<boolean> {
    return dialog.confirm({
        type: 'warning',
        title: $L('切换到「完全允许」？'),
        content: [
            $L('切换后，(*)做下面这些事都不再问你：', name),
            `· ${$L('删除任务、文件、项目等内容')}`,
            `· ${$L('以你的名义给别人发消息')}`,
            `· ${$L('修改其他应用里的数据')}`,
            $L('它仍然只能做你自己有权限做的事。之后可以随时切回来。'),
        ].join('<br>'),
        okText: $L('切换'),
        okType: 'warning',
    })
}
