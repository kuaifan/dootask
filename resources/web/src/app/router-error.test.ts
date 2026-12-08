import {beforeEach, describe, expect, it, vi} from 'vitest'

vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    isApp: true,
}))
vi.mock('@/platform/location', () => ({isLocalHost: () => true}))
vi.mock('@/platform/page', () => ({reloadPage: vi.fn()}))

import {reloadPage} from '@/platform/page'
import {isChunkLoadError, recoverChunkLoadError} from './router'

beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    window.location.hash = '#/manage/dashboard'
})

describe('router chunk load recovery', () => {
    it('识别常见动态模块加载失败错误', () => {
        expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
        expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: http://localhost:22223/js/build/ApplicationPage.js'))).toBe(true)
        expect(isChunkLoadError(new Error('normal error'))).toBe(false)
    })

    it('在 App 本地服务模式下切到目标 hash 并重载，10 秒内同路径不重复刷新', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
            const err = new TypeError('Importing a module script failed.')
            expect(recoverChunkLoadError(err, '/manage/application')).toBe(true)
            expect(window.location.hash).toBe('#/manage/application')
            expect(reloadPage).toHaveBeenCalledTimes(1)

            // 10 秒冷却期内同路径不再触发刷新
            expect(recoverChunkLoadError(err, '/manage/application')).toBe(false)
            expect(reloadPage).toHaveBeenCalledTimes(1)

            // 非 chunk 错误不触发刷新
            expect(recoverChunkLoadError(new Error('other'), '/manage/file')).toBe(false)
            expect(reloadPage).toHaveBeenCalledTimes(1)
        } finally {
            warn.mockRestore()
        }
    })
})
