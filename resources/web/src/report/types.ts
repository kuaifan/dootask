/**
 * 工作汇报的数据结构（report/my、report/receive、report/detail）
 */

export type ReportType = 'weekly' | 'daily'

/** 接收人（带我是否已读） */
export interface ReportReceiver {
    userid: number
    pivot: {
        receive_at: string
        /** 0 未读、1 已读 */
        read: number
    }
}

export interface ReportItem {
    id: number
    /** 末尾带一到两段 [周期] 的标题，如 "张三的周报[11月第3周][(2026-11-16~2026-11-22)]" */
    title: string
    type: ReportType
    /** 汇报人 */
    userid: number
    created_at: string
    /** 接收人 ID */
    receives: number[]
    receives_user: ReportReceiver[]
    /** 我的接收时间（只在收到的汇报里有） */
    receive_at?: string
}

/** 汇报抽屉的标签 */
export type ReportTab = 'my' | 'receive'

/** 我对这份汇报保存的 AI 分析 */
export interface ReportAnalysis {
    text: string
    model?: string
    updated_at?: string | null
}

/** report/detail：列表字段 + 正文、周期、分享人、我的 AI 分析 */
export interface ReportDetail extends ReportItem {
    content: string
    sign?: string
    receives_user: (ReportReceiver & {nickname?: string})[]
    /** 通过分享码打开时的分享信息 */
    report_link?: {userid: number, created_at: string}
    ai_analysis?: ReportAnalysis | null
}
