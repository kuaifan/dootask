import {afterEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref, type EffectScope} from 'vue'
import {aboveLayers, closeMaskedLayers, closeTopLayer, masked, maskLayer, useLayer} from './stack'

const scopes: EffectScope[] = []

function open(options: Parameters<typeof useLayer>[1] = {}) {
    const scope = effectScope()
    scopes.push(scope)
    const visible = ref(true)
    const layer = scope.run(() => useLayer(visible, options))!
    return {visible, scope, ...layer}
}

afterEach(() => {
    scopes.splice(0).forEach(scope => scope.stop())
})

describe('useLayer', () => {
    it('后打开的层级更高，栈空后重新从头计数', () => {
        const a = open()
        const b = open()
        expect(b.zIndex.value).toBeGreaterThan(a.zIndex.value)
        expect(b.isTop()).toBe(true)
        expect(a.isTop()).toBe(false)
        expect(aboveLayers()).toBe(b.zIndex.value + 1)
        const first = a.zIndex.value
        scopes.splice(0).forEach(scope => scope.stop())
        expect(open().zIndex.value).toBe(first)
    })

    it('关闭后出栈，z-index 保留到下次打开', async () => {
        const a = open()
        const z = a.zIndex.value
        a.visible.value = false
        await nextTick()
        expect(a.isTop()).toBe(false)
        expect(a.zIndex.value).toBe(z)
    })

    it('raise 把已打开的层挪到最上面', () => {
        const a = open()
        const b = open()
        a.raise()
        expect(a.isTop()).toBe(true)
        expect(a.zIndex.value).toBeGreaterThan(b.zIndex.value)
    })

    it('Esc 只交给最上面的层，处理后别的层不再处理', () => {
        const backA = vi.fn()
        const backB = vi.fn()
        const a = open({onBack: backA})
        const b = open({onBack: backB})
        const event = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true})
        // 下面的层先收到（如弹窗在浮窗之前注册监听）也不处理
        a.onEscape(event)
        expect(backA).not.toHaveBeenCalled()
        b.onEscape(event)
        expect(backB).toHaveBeenCalledOnce()
        expect(event.defaultPrevented).toBe(true)
        // b 关掉后 a 成了最上面，同一次按键也不再处理
        scopes[1]!.stop()
        a.onEscape(event)
        expect(backA).not.toHaveBeenCalled()
    })

    it('遮罩跟随最上面带遮罩的层', async () => {
        const a = open({mask: true})
        open()
        expect(masked.value).toBe(true)
        expect(maskLayer.value?.zIndex).toBe(a.zIndex.value)
        a.visible.value = false
        await nextTick()
        expect(masked.value).toBe(false)
    })

    it('主程序浮层入栈时释放底层 iframe 焦点；retainIframeFocus 为 true 时保留焦点', () => {
        const iframe = document.createElement('iframe')
        document.body.appendChild(iframe)
        const blurSpy = vi.spyOn(iframe, 'blur')
        Object.defineProperty(document, 'activeElement', {value: iframe, configurable: true})

        try {
            open({retainIframeFocus: true})
            expect(blurSpy).not.toHaveBeenCalled()

            open()
            expect(blurSpy).toHaveBeenCalledOnce()
        } finally {
            delete (document as unknown as Record<string, unknown>).activeElement
            iframe.remove()
        }
    })
})

describe('closeTopLayer', () => {
    it('交给最上面的层，没有层时返回 false', () => {
        expect(closeTopLayer()).toBe(false)
        const below = vi.fn()
        const top = vi.fn()
        open({onBack: below})
        open({onBack: top})
        expect(closeTopLayer()).toBe(true)
        expect(top).toHaveBeenCalledOnce()
        expect(below).not.toHaveBeenCalled()
    })

    it('没有 onBack 的层挡住返回但不关闭', () => {
        open()
        expect(closeTopLayer()).toBe(true)
    })
})

describe('closeMaskedLayers', () => {
    it('从上到下只关闭带遮罩的浮层，保留无遮罩浮层', () => {
        const order: string[] = []
        open({mask: true, onBack: () => order.push('bottom-mask')})
        open({mask: false, onBack: () => order.push('float')})
        open({mask: true, onBack: () => order.push('top-mask')})
        closeMaskedLayers()
        expect(order).toEqual(['top-mask', 'bottom-mask'])
    })
})
