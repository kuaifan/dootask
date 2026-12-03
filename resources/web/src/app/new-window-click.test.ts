import {beforeAll, describe, expect, it, vi} from 'vitest'
import {isNewWindowClick, setupNewWindowClick} from './new-window-click'

vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    isElectron: true,
    isApp: false,
}))

beforeAll(() => {
    setupNewWindowClick()
})

function clickWith(init: MouseEventInit): boolean {
    let result = false
    const button = document.createElement('button')
    button.addEventListener('click', () => {
        result = isNewWindowClick()
    })
    document.body.append(button)
    button.dispatchEvent(new MouseEvent('click', {bubbles: true, ...init}))
    button.remove()
    return result
}

describe('⌘ / Ctrl + 点击', () => {
    it('按着 ⌘ 或 Ctrl 的这次点击算独立窗口', () => {
        expect(clickWith({metaKey: true})).toBe(true)
        expect(clickWith({ctrlKey: true})).toBe(true)
    })

    it('没按着不算', () => {
        expect(clickWith({})).toBe(false)
        expect(clickWith({shiftKey: true})).toBe(false)
    })

    it('这次点击处理完就清掉', async () => {
        clickWith({metaKey: true})
        expect(isNewWindowClick()).toBe(true)
        await new Promise(resolve => setTimeout(resolve))
        expect(isNewWindowClick()).toBe(false)
    })
})
