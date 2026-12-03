/**
 * 进度条、环形进度共用：百分比取整夹到 0–100；normal 到 100 自动变 success
 */

export type ProgressStatus = 'normal' | 'success' | 'danger'

export function progressValue(percent: number): number {
    return Math.floor(Math.min(100, Math.max(0, percent || 0)))
}

export function progressStatus(status: ProgressStatus, value: number): ProgressStatus {
    return status === 'normal' && value >= 100 ? 'success' : status
}

/** 进度色（CSS 变量），使用方写成 --progress-color 给条和文字用 */
export const PROGRESS_COLOR: Record<ProgressStatus, string> = {
    normal: 'var(--color-primary)',
    success: 'var(--color-success)',
    danger: 'var(--color-danger)',
}
