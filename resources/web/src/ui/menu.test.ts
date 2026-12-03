import {afterEach, describe, expect, it} from 'vitest'
import {closeMenu, menuOpen, menuRequest, openMenu} from './menu'

afterEach(() => {
    menuOpen.value = false
    menuRequest.value = null
})

describe('openMenu', () => {
    it('记下请求，由 MenuHost 弹出', () => {
        const target = document.createElement('div')
        openMenu({target, items: [{label: 'a'}]})
        expect(menuRequest.value?.target).toBe(target)
    })

    it('开着时对同一个元素再调一次是收起', () => {
        const target = document.createElement('div')
        const request = {target, items: []}
        openMenu(request)
        menuOpen.value = true
        openMenu({target, items: []})
        expect(menuOpen.value).toBe(false)
        expect(menuRequest.value).toBe(request)
    })

    it('换目标或按位置弹出时换成新的请求', () => {
        openMenu({target: document.createElement('div'), items: []})
        menuOpen.value = true
        const next = {target: {x: 1, y: 2}, items: []}
        openMenu(next)
        expect(menuRequest.value).toBe(next)
        closeMenu()
        expect(menuOpen.value).toBe(false)
    })
})
