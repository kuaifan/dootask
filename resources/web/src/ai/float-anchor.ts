/**
 * 浮动按钮的位置：桌面浮窗打开 / 关闭时从按钮处放大、缩回
 * 按钮按记下的位置算中心点，不读 DOM（窗口打开时按钮已隐藏）
 */
let getCenter: (() => {x: number, y: number} | null) | null = null

export function setFloatAnchor(fn: typeof getCenter) {
    getCenter = fn
}

export function floatAnchor(): {x: number, y: number} | null {
    return getCenter?.() ?? null
}
