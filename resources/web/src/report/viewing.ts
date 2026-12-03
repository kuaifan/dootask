/**
 * 工作报告抽屉正在看什么（AI 助手页面上下文用）：标签、详情层的汇报、编辑层的汇报（0 为新增）
 */
import {shallowReactive} from 'vue'
import type {ReportTab} from './types'

export const reportViewing = shallowReactive({
    tab: 'my' as ReportTab,
    detail: null as {id: number, title: string} | null,
    editId: null as number | null,
})
