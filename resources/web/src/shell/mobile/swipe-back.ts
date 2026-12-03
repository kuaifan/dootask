/**
 * 边缘侧滑返回的手势判定（参考 Framework7：一判定是横向移动就跟手，快速轻扫即返回）
 */

/** 距左边缘多少像素内起手 */
export const EDGE_WIDTH = 24
/** 右移超过它、且横向多于竖向时激活 */
const ACTIVATE_DISTANCE = 5
/** 激活前竖移超过它放弃 */
const VERTICAL_SLOP = 10
/** 激活前左移超过它放弃 */
const LEFT_SLOP = 5
/** 松手时右移达到页面宽度的比例即返回 */
const COMPLETE_RATIO = 0.3
/** 快速轻扫：至少右移这么多，且手势在 QUICK_DURATION 内完成或松手速度达到 FLING_VELOCITY（像素/毫秒） */
const FLING_DISTANCE = 10
const QUICK_DURATION = 300
const FLING_VELOCITY = 0.5
/** 速度按最近这么多毫秒内的移动计算 */
const VELOCITY_WINDOW = 100

export type GestureState = 'pending' | 'active' | 'cancelled'

interface Sample {
    x: number
    y: number
    t: number
}

export class SwipeTracker {
    state: GestureState = 'pending'
    private readonly start: Sample
    private samples: Sample[]
    /** 激活时已右移的距离 */
    private activeDx = 0

    constructor(x: number, y: number, t: number) {
        this.start = {x, y, t}
        this.samples = [this.start]
    }

    /** 手指右移的距离 */
    get dx(): number {
        return Math.max(0, this.samples.at(-1)!.x - this.start.x)
    }

    /** 页面该移动的距离：激活时从 0 起步，之后与手指同步移动 */
    get offset(): number {
        return this.state === 'active' ? Math.max(0, this.dx - this.activeDx) : 0
    }

    /** 记录一次移动，返回当前状态 */
    move(x: number, y: number, t: number): GestureState {
        this.samples.push({x, y, t})
        this.samples = this.samples.filter(sample => t - sample.t <= VELOCITY_WINDOW || sample === this.samples.at(-1))
        if (this.state === 'pending') {
            const dx = x - this.start.x
            const dy = Math.abs(y - this.start.y)
            if (dy > VERTICAL_SLOP || dx < -LEFT_SLOP) {
                this.state = 'cancelled'
            } else if (dx > ACTIVATE_DISTANCE) {
                this.state = dx > dy ? 'active' : 'cancelled'
                this.activeDx = dx
            }
        }
        return this.state
    }

    /** 横向速度（像素/毫秒），向右为正 */
    velocity(): {x: number, y: number} {
        const first = this.samples[0], last = this.samples.at(-1)!
        const dt = last.t - first.t
        if (dt <= 0) {
            return {x: 0, y: 0}
        }
        return {x: (last.x - first.x) / dt, y: (last.y - first.y) / dt}
    }

    /** 松手时是否返回 */
    shouldComplete(width: number): boolean {
        const {x: vx, y: vy} = this.velocity()
        const flungLeft = vx < -FLING_VELOCITY / 2
        if (flungLeft) {
            return false
        }
        if (this.dx >= width * COMPLETE_RATIO) {
            return true
        }
        const quick = this.samples.at(-1)!.t - this.start.t < QUICK_DURATION
        return this.dx >= FLING_DISTANCE && (quick || (vx >= FLING_VELOCITY && Math.abs(vx) > Math.abs(vy)))
    }
}

/**
 * iOS 浏览器（非主屏 Web App）自带边缘滑动返回，页面内手势会和它冲突，交给系统处理
 */
export function hasNativeSwipeBack(userAgent: string, maxTouchPoints: number, standalone: boolean): boolean {
    const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
    return ios && !standalone && !/_kuaifan_eeui/.test(userAgent)
}
