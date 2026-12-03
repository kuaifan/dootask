import {createPinia, setActivePinia} from 'pinia'
import {beforeEach, describe, expect, it} from 'vitest'
import {normalizeBadgeMap, useAppBadgeStore} from './badges'

describe('normalizeBadgeMap', () => {
    it('只保留有数字或红点的项，非法数据忽略', () => {
        expect(normalizeBadgeMap({
            okr: {'': {count: '3', dot: false}, 'todo': {count: 0, dot: false}},
            ai: {chat: {count: 0, dot: true}},
            bad: null,
            empty: {x: {count: 0}},
        })).toEqual({
            okr: {'': {count: 3, dot: false}},
            ai: {chat: {count: 0, dot: true}},
        })
        expect(normalizeBadgeMap(null)).toEqual({})
        expect(normalizeBadgeMap([])).toEqual({})
    })
})

describe('useAppBadgeStore', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('增量设置、求和、红点、清除应用', () => {
        const store = useAppBadgeStore()
        store.set({appid: 'okr', count: 2})
        store.set({appid: 'okr', menu_key: 'b', count: '3'})
        store.set({appid: 'ai', menu_key: 'x', dot: true})
        expect(store.total).toBe(5)
        expect(store.anyDot).toBe(true)
        expect(store.badge('okr')).toEqual({count: 2, dot: false})
        expect(store.badge('none', 'k')).toEqual({count: 0, dot: false})
        store.clearApp('ai')
        expect(store.anyDot).toBe(false)
    })
})
