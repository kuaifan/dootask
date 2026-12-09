import {afterEach, describe, expect, it, vi} from 'vitest'
import {recentClickOrigin, resetClickOrigin, resolveOriginRect, setupClickOrigin} from './click-origin'

afterEach(() => {
    resetClickOrigin()
    vi.useRealTimers()
    document.body.innerHTML = ''
})

describe('click-origin', () => {
    it('记录最近一次鼠标点击坐标与元素，超时失效', () => {
        vi.useFakeTimers()
        setupClickOrigin()
        const button = document.createElement('button')
        const span = document.createElement('span')
        button.appendChild(span)
        document.body.appendChild(button)
        span.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1, clientX: 320, clientY: 180}))
        const origin = recentClickOrigin()
        expect(origin?.x).toBe(320)
        expect(origin?.y).toBe(180)
        expect(origin?.target?.deref()).toBe(button)
        vi.advanceTimersByTime(900)
        expect(recentClickOrigin()).toBeNull()
    })

    it('键盘合成点击（0,0 且 detail=0）清空旧坐标', () => {
        setupClickOrigin()
        window.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1, clientX: 120, clientY: 240}))
        expect(recentClickOrigin()?.x).toBe(120)
        window.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 0, clientX: 0, clientY: 0}))
        expect(recentClickOrigin()).toBeNull()
    })

    it('resolveOriginRect：元素在视口内可见时返回中心坐标，移除或隐藏后返回 null', () => {
        const button = document.createElement('button')
        document.body.appendChild(button)
        vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
            left: 100, top: 200, width: 80, height: 32, right: 180, bottom: 232, x: 100, y: 200, toJSON: () => ({}),
        })
        const origin = {x: 120, y: 210, target: new WeakRef(button)}
        expect(resolveOriginRect(origin)).toEqual({x: 140, y: 216})

        button.remove()
        expect(resolveOriginRect(origin)).toBeNull()
    })
})
