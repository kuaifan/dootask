import {describe, expect, it} from 'vitest'
import {SwipeTracker, hasNativeSwipeBack} from './swipe-back'

function drag(points: [number, number, number][]) {
    const [x, y, t] = points[0]
    const tracker = new SwipeTracker(x, y, t)
    for (const point of points.slice(1)) {
        tracker.move(...point)
    }
    return tracker
}

describe('SwipeTracker', () => {
    it('右移超过 5px 且横向多于竖向时激活', () => {
        expect(drag([[5, 100, 0], [9, 100, 16]]).state).toBe('pending')
        expect(drag([[5, 100, 0], [12, 100, 16]]).state).toBe('active')
        expect(drag([[5, 100, 0], [12, 108, 16]]).state).toBe('cancelled')
    })

    it('先竖移或左移则放弃', () => {
        expect(drag([[5, 100, 0], [8, 112, 16]]).state).toBe('cancelled')
        expect(drag([[20, 100, 0], [14, 100, 16]]).state).toBe('cancelled')
    })

    it('激活后竖移不再放弃', () => {
        expect(drag([[5, 100, 0], [30, 100, 16], [60, 200, 32]]).state).toBe('active')
    })

    it('激活时页面从 0 起步，之后与手指同步', () => {
        expect(drag([[5, 100, 0], [9, 100, 16]]).offset).toBe(0)
        expect(drag([[5, 100, 0], [12, 100, 16]]).offset).toBe(0)
        expect(drag([[5, 100, 0], [12, 100, 16], [32, 100, 32]]).offset).toBe(20)
    })

    it('超过 30% 宽度返回，慢速短距离回弹', () => {
        expect(drag([[5, 100, 0], [130, 100, 500]]).shouldComplete(390)).toBe(true)
        expect(drag([[5, 100, 0], [60, 100, 500]]).shouldComplete(390)).toBe(false)
    })

    it('300ms 内轻扫或快速右甩短距离也返回，最后向左甩则回弹', () => {
        expect(drag([[5, 100, 0], [12, 100, 100], [20, 100, 250]]).shouldComplete(390)).toBe(true)
        expect(drag([[5, 100, 0], [12, 100, 16], [14, 100, 250]]).shouldComplete(390)).toBe(false)
        expect(drag([[5, 100, 0], [30, 100, 400], [60, 100, 450]]).shouldComplete(390)).toBe(true)
        expect(drag([[5, 100, 0], [200, 100, 300], [150, 100, 340]]).shouldComplete(390)).toBe(false)
    })
})

describe('hasNativeSwipeBack', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
    it('只有 iOS 浏览器自带', () => {
        expect(hasNativeSwipeBack(iphone, 5, false)).toBe(true)
        expect(hasNativeSwipeBack(iphone, 5, true)).toBe(false)
        expect(hasNativeSwipeBack(`${iphone} ios_kuaifan_eeui/1.0`, 5, false)).toBe(false)
        expect(hasNativeSwipeBack('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, false)).toBe(true)
        expect(hasNativeSwipeBack('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, false)).toBe(false)
        expect(hasNativeSwipeBack('Mozilla/5.0 (Linux; Android 14)', 5, false)).toBe(false)
    })
})
