/**
 * 记录最近一次真实指针点击的视口坐标与触发元素，供浮窗打开时从点击处放大弹出、关闭时若原元素仍可见则缩回原位
 * - 用 WeakRef 持有元素，避免阻止卸载后的 DOM 被回收
 * - 键盘回车触发的合成 click（detail === 0 且坐标为 0）清空记录，避免误用更早的鼠标位置
 * - 超过有效期视为无点击起点，调用方回退到原地居中弹出
 */
export interface ClickOrigin {
    x: number
    y: number
    target?: WeakRef<Element>
}

const DEFAULT_MAX_AGE = 800
const ANCHOR_SELECTOR = 'button, a, [role="button"], li'

let last: (ClickOrigin & {at: number}) | null = null
let installed = false

function captureTarget(target: EventTarget | null): WeakRef<Element> | undefined {
    if (!(target instanceof Element)) {
        return undefined
    }
    return new WeakRef(target.closest(ANCHOR_SELECTOR) ?? target)
}

function onPointerDown(event: PointerEvent): void {
    if (event.button === 0 && (event.clientX !== 0 || event.clientY !== 0)) {
        last = {x: event.clientX, y: event.clientY, target: captureTarget(event.target), at: Date.now()}
    }
}

function onClick(event: MouseEvent): void {
    if (event.detail === 0 && event.clientX === 0 && event.clientY === 0) {
        last = null
    } else if (event.clientX !== 0 || event.clientY !== 0) {
        last = {x: event.clientX, y: event.clientY, target: captureTarget(event.target), at: Date.now()}
    }
}

export function setupClickOrigin(): void {
    if (installed) {
        return
    }
    installed = true
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('click', onClick, true)
}

/** 读取最近一次有效点击坐标与触发元素；无记录或已过期返回 null */
export function recentClickOrigin(maxAge = DEFAULT_MAX_AGE): ClickOrigin | null {
    if (!last || Date.now() - last.at > maxAge) {
        return null
    }
    return {x: last.x, y: last.y, target: last.target}
}

/** 解析原触发元素当前在视口内的中心位置；若元素已卸载、隐藏或滚出视口返回 null */
export function resolveOriginRect(origin: ClickOrigin | null | undefined): {x: number, y: number} | null {
    const el = origin?.target?.deref()
    if (!el || !el.isConnected) {
        return null
    }
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
        return null
    }
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) {
        return null
    }
    return {x, y}
}

/** 测试用：清空记录 */
export function resetClickOrigin(): void {
    last = null
}
