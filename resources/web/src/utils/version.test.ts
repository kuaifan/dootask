import {describe, expect, it} from 'vitest'
import {compareVersion} from './version'

describe('compareVersion', () => {
    it('逐段按数字比较', () => {
        expect(compareVersion('0.18.9', '0.19.0')).toBe(-1)
        expect(compareVersion('1.10.38', '1.9.99')).toBe(1)
        expect(compareVersion('1.2.3', '1.2.3')).toBe(0)
    })

    it('缺的段当 0，开头的 v 忽略', () => {
        expect(compareVersion('1.2', '1.2.0')).toBe(0)
        expect(compareVersion('v1.2.1', '1.2')).toBe(1)
    })
})
