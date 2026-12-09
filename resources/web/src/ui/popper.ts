/**
 * 气泡、菜单共用的定位工具
 */
import type {ReferenceElement} from 'reka-ui'

export type Side = 'top' | 'bottom' | 'left' | 'right'
export type Placement = Side | `${Side}-start` | `${Side}-end`

/** 在指定位置弹出：页面元素，或一块区域（如右键时鼠标所在的点） */
export type PointTarget = Element | {x: number, y: number, width?: number, height?: number}

/** 与 reference 的间距：贴着元素 6，在某个点弹出 2 */
export const POPPER_OFFSET = 6
export const POINT_OFFSET = 2
/** 贴边时离窗口边缘至少留这么多 */
export const COLLISION_PADDING = 8

export function splitPlacement(placement: Placement): {side: Side, align: 'start' | 'center' | 'end'} {
    const [side, align = 'center'] = placement.split('-') as [Side, 'start' | 'end' | undefined]
    return {side, align}
}

export function pointReference(target: PointTarget): ReferenceElement {
    if (target instanceof Element) {
        return target
    }
    const {x, y, width = 0, height = 0} = target
    return {getBoundingClientRect: () => new DOMRect(x, y, width, height)}
}

/**
 * 外框定位：气泡摆在 anchor 外面（上下方向时贴它的上 / 下沿，左右对齐仍跟触发元素）
 */
export function anchorReference(reference: Element, anchor: Element, side: Side): ReferenceElement {
    const vertical = side === 'top' || side === 'bottom'
    return {
        contextElement: reference,
        getBoundingClientRect: () => {
            const r = reference.getBoundingClientRect()
            const a = anchor.getBoundingClientRect()
            return vertical ? new DOMRect(r.x, a.y, r.width, a.height) : new DOMRect(a.x, r.y, a.width, r.height)
        },
    }
}

/**
 * 包装定位锚点：当 getFrozen() 返回非空 DOMRect 时锁定坐标（用于菜单关闭淡出期间避免锚点移动导致位置闪跳）
 */
export function freezableReference(base: ReferenceElement, getFrozen: () => DOMRect | null): ReferenceElement {
    const contextElement = base instanceof Element ? base : base.contextElement
    return {
        ...(contextElement ? {contextElement} : {}),
        getBoundingClientRect: () => getFrozen() ?? base.getBoundingClientRect(),
    }
}

/** 元素所在容器里最高的层级（触发元素放在自定了高层级的浮窗里时，浮层要比它更高） */
export function hostZIndex(element: Element | null | undefined): number {
    let max = 0
    for (let el = element; el && el !== document.body; el = el.parentElement) {
        const z = parseInt(getComputedStyle(el).zIndex)
        if (z > max) {
            max = z
        }
    }
    return max
}
