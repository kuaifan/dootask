import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {userUrlRoute} from './user-url'

const state = vi.hoisted(() => ({localHost: true}))

// jsdom 的页面地址固定是 localhost，网页场景靠这里模拟
vi.mock('@/platform/location', () => ({isLocalHost: () => state.localHost}))

describe('userUrlRoute', () => {
    const original = window.systemInfo

    beforeEach(() => {
        window.systemInfo = {...original, apiUrl: 'https://srv.example.com/api/'}
    })

    afterEach(() => {
        window.systemInfo = original
        state.localHost = true
    })

    it('内置资源：本地页面取 hash 路由（带参数）', () => {
        const local = new URL('/index.html#/single/report/detail/5?language=zh', window.location.href).href
        expect(userUrlRoute(local)).toBe('/single/report/detail/5?language=zh')
    })

    it('服务器页面取路径和参数', () => {
        expect(userUrlRoute('https://srv.example.com/single/report/detail/5?token=x')).toBe('/single/report/detail/5?token=x')
    })

    it('网页：当前站点就是服务器，按路径', () => {
        state.localHost = false
        window.systemInfo = {...original, apiUrl: null}
        expect(userUrlRoute(new URL('/single/file/3#x', window.location.href).href)).toBe('/single/file/3')
    })

    it('外站和解析不了的地址为 null', () => {
        expect(userUrlRoute('https://other.example.com/single/report/detail/5')).toBeNull()
        expect(userUrlRoute('not a url')).toBeNull()
    })
})
