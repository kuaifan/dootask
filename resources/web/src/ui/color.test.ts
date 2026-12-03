/* eslint-disable local/no-hardcoded-color -- 测的就是色值 */
import {describe, expect, it} from 'vitest'
import {normalizeHex} from './color'

describe('normalizeHex', () => {
    it('三位、六位、带不带 # 都规整为小写六位，其它为空', () => {
        expect(normalizeHex('#ABC')).toBe('#aabbcc')
        expect(normalizeHex(' 2D8CF0 ')).toBe('#2d8cf0')
        expect(normalizeHex('#12345')).toBe('')
        expect(normalizeHex('red')).toBe('')
        expect(normalizeHex(null)).toBe('')
    })
})
