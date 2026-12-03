/**
 * 汇报的 Electron 独立窗口：查看、新增 / 修改；编辑窗口保存成功后广播给主窗口
 */
import {ref} from 'vue'
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import type {ReportItem} from './types'

/** 编辑页保存成功的广播频道 */
export const REPORT_SAVED_CHANNEL = 'reportSaveSuccess'

/** 独立窗口保存成功的次数，抽屉开着时据此切回「我的汇报」并刷新 */
export const reportSavedCount = ref(0)

export function openReportDetailWindow(report: Pick<ReportItem, 'id' | 'title'>): void {
    openWindow(apiUrl(`../single/report/detail/${report.id}`), {name: `report-detail-${report.id}`, title: report.title})
}

export function openReportEditWindow(id: number): void {
    openWindow(apiUrl(`../single/report/edit/${id}`), {name: `report-edit-${id}`, title: $L(id > 0 ? '修改报告' : '新增报告')})
}
