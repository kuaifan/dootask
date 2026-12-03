import {describe, expect, it} from 'vitest'
import {isEmail} from './validate'

describe('isEmail', () => {
    it('常见邮箱通过', () => {
        expect(isEmail('a.b-c@mail.example.com')).toBe(true)
        expect(isEmail('user@example.cn')).toBe(true)
    })

    it('缺少 @ 或域名不通过', () => {
        expect(isEmail('abc')).toBe(false)
        expect(isEmail('abc@')).toBe(false)
        expect(isEmail('@a.com')).toBe(false)
    })
})
