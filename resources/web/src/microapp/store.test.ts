import {describe, expect, it} from 'vitest'
import {buildAppstoreUrl} from './store'

describe('buildAppstoreUrl', () => {
    const base = 'appstore/internal?language={system_lang}&theme={system_theme}&hide_apps={store_hidden_app_ids}'

    it('未返回构建指纹时保持原入口地址以兼容旧版商店', () => {
        expect(buildAppstoreUrl()).toBe(base)
        expect(buildAppstoreUrl('')).toBe(base)
        expect(buildAppstoreUrl('   ')).toBe(base)
    })

    it('返回构建指纹时追加 _v 参数并正确编码', () => {
        expect(buildAppstoreUrl('a1b2c3d4e5f6')).toBe(`${base}&_v=a1b2c3d4e5f6`)
        expect(buildAppstoreUrl(' 0.12.1+build/1 ')).toBe(`${base}&_v=0.12.1%2Bbuild%2F1`)
    })
})
