/**
 * 工作流状态的颜色：自定义颜色优先，否则按状态（未开始、进行中、待测试、已完成）取主题色；都没有时为空
 */
export type FlowStatus = 'start' | 'progress' | 'test' | 'end'

const STATUS_COLORS: Record<FlowStatus, string> = {
    start: 'var(--color-status-start)',
    progress: 'var(--color-status-progress)',
    test: 'var(--color-status-test)',
    end: 'var(--color-status-end)',
}

export function flowTone(status: string | null | undefined, color?: string | null): string {
    if (color && /^#[0-9a-f]{6}$/i.test(color)) {
        return color
    }
    return status && status in STATUS_COLORS ? STATUS_COLORS[status as FlowStatus] : ''
}
