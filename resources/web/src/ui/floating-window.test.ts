import {afterEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref, type EffectScope} from 'vue'
import {closeTopLayer} from './layer/stack'
import {isInteractiveTarget, useFloatingWindow} from './floating-window'

const scopes: EffectScope[] = []

function create(overrides: Partial<Parameters<typeof useFloatingWindow>[0]> = {}) {
    const scope = effectScope()
    scopes.push(scope)
    const open = ref(true)
    const element = ref<HTMLElement | null>(document.createElement('div'))
    const onClose = vi.fn(() => {
        open.value = false
    })
    const win = scope.run(() => useFloatingWindow({
        open,
        element,
        min: {width: 400, height: 420},
        defaultSize: {width: 720, height: 640},
        onClose,
        ...overrides,
    }))!
    return {scope, open, element, onClose, win}
}

afterEach(() => {
    scopes.splice(0).forEach(scope => scope.stop())
    vi.restoreAllMocks()
})

describe('useFloatingWindow', () => {
    it('初始关闭状态初始化不报错，随后打开可正常加载与定位', async () => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200})
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 800})
        const open = ref(false)
        const load = vi.fn(async () => ({}))
        const {win} = create({open, load})
        expect(win.ready.value).toBe(false)
        expect(load).not.toHaveBeenCalled()
        open.value = true
        await nextTick()
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(load).toHaveBeenCalledOnce()
        expect(win.ready.value).toBe(true)
        expect(win.left.value).toBe(240)
        expect(win.top.value).toBe(80)
    })

    it('默认居中且不超过视口可用尺寸', () => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200})
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 800})
        const {win} = create()
        expect(win.size).toEqual({width: 720, height: 640})
        expect(win.left.value).toBe(240)
        expect(win.top.value).toBe(80)
    })

    it('全屏时返回键先退出全屏，再关闭浮窗', () => {
        const {win, onClose} = create()
        win.toggleFullscreen()
        expect(win.fullscreen.value).toBe(true)
        expect(closeTopLayer()).toBe(true)
        expect(win.fullscreen.value).toBe(false)
        expect(onClose).not.toHaveBeenCalled()
        expect(closeTopLayer()).toBe(true)
        expect(onClose).toHaveBeenCalledOnce()
    })

    it('读取持久化位置与尺寸并限制在视口内', async () => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1000})
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 700})
        const {win} = create({
            load: async () => ({
                size: {width: 1500, height: 500},
                position: {x: 40, y: 30, fromRight: false, fromBottom: false},
            }),
        })
        await nextTick()
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(win.ready.value).toBe(true)
        // 宽被限制为 1000 - 24 = 976，左偏移钳制到 margin = 12
        expect(win.size.width).toBe(976)
        expect(win.size.height).toBe(500)
        expect(win.left.value).toBe(12)
        expect(win.top.value).toBe(30)
    })

    it('拖动与结束时触发 save；交互元素不触发拖动', () => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200})
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 800})
        const save = vi.fn()
        const {win} = create({save})
        const header = document.createElement('div')
        const button = document.createElement('button')
        header.appendChild(button)

        expect(isInteractiveTarget(button)).toBe(true)
        expect(isInteractiveTarget(header)).toBe(false)

        // 点击按钮不拖动
        win.onDragStart(new PointerEvent('pointerdown', {button: 0, clientX: 300, clientY: 100}))
        const startLeft = win.left.value
        window.dispatchEvent(new PointerEvent('pointermove', {buttons: 1, clientX: 350, clientY: 140}))
        expect(win.left.value).toBe(startLeft + 50)
        expect(win.top.value).toBe(120)
        window.dispatchEvent(new PointerEvent('pointerup'))
        expect(win.moving.value).toBe(false)
        expect(save).toHaveBeenCalledOnce()
    })
})
