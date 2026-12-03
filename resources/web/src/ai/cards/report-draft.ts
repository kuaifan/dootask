/** 汇报草稿卡的草稿与提交（网页卡片与 App 原生卡片共用） */
import {post} from '@/api/client'
import type {ReportDraft} from '@/report/draft'
import type {ReportDraftData} from './types'

export function reportDraftOf(data: ReportDraftData): ReportDraft {
    return {
        type: data.type ?? 'daily',
        sign: data.sign ?? '',
        title: data.title ?? '',
        content: data.content ?? '',
        receive: (data.receivers ?? []).map(({userid}) => userid),
    }
}

/** 按草稿直接提交汇报，返回 {id, msg} */
export async function storeReportDraft(data: ReportDraftData): Promise<{id: number, msg: string}> {
    const {data: report, msg} = await post<{id: number}>('report/store', {...reportDraftOf(data), offset: 0})
    return {id: report.id, msg}
}
