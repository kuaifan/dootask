import {beforeEach, describe, expect, it, vi} from 'vitest'
import {takeLaunchParams} from './launch'

describe('takeLaunchParams', () => {
    it('取走 history 模式 search 里的参数，保留其它参数', () => {
        const {params, url} = takeLaunchParams('https://a.com/token?token=t1&from=x&language=en')
        expect(params).toEqual({token: 't1', language: 'en'})
        expect(url).toBe('https://a.com/token?from=x')
    })

    it('取走 hash 模式 # 后面的参数', () => {
        const {params, url} = takeLaunchParams('http://localhost/index.html#/single/task/1?userid=3&token=t2&theme=dark')
        expect(params).toEqual({userid: '3', token: 't2', theme: 'dark'})
        expect(url).toBe('http://localhost/index.html#/single/task/1')
    })
})

describe('启动参数导出', () => {
    beforeEach(() => {
        vi.resetModules()
        localStorage.clear()
    })

    it('单独的 token 给 /token 页，不算登录身份', async () => {
        window.history.replaceState(null, '', '/token?token=t1&from=x')
        const launch = await import('./launch')
        expect(launch.launchToken).toBe('t1')
        expect(launch.launchUser).toBeNull()
        expect(window.location.search).toBe('?from=x')
    })

    it('userid + token 是登录身份，语言主题写入本地设置', async () => {
        window.history.replaceState(null, '', '/manage/dashboard?userid=3&token=t2&language=en&theme=dark')
        const launch = await import('./launch')
        expect(launch.launchUser).toEqual({userid: 3, token: 't2'})
        expect(localStorage.getItem('__system:languageName__')).toBe('en')
        expect(localStorage.getItem('__system:themeConf__')).toBe('dark')
        expect(window.location.search).toBe('')
    })
})
