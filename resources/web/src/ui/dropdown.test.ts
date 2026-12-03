import {describe, expect, it} from 'vitest'
import {joinMenuGroups} from './dropdown'

describe('joinMenuGroups', () => {
    it('组间第一项加分隔线，空组跳过', () => {
        const items = joinMenuGroups([[{label: 'a'}, {label: 'b'}], [], [{label: 'c'}], [{label: 'd'}]])
        expect(items.map(item => [item.label, !!item.divided])).toEqual([['a', false], ['b', false], ['c', true], ['d', true]])
    })

    it('第一组为空时第一项不加分隔线', () => {
        expect(joinMenuGroups([[], [{label: 'a'}]])[0].divided).toBeFalsy()
    })
})
