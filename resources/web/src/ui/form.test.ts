import {describe, expect, it} from 'vitest'
import {getByPath, isEmptyValue, matchTrigger, setByPath, validateRules} from './form'

describe('validateRules', () => {
    it('必填：空字符串、null、空数组算空', async () => {
        for (const value of ['', null, undefined, []]) {
            expect(await validateRules([{required: true}], value)).toBe('此项为必填')
        }
        expect(await validateRules([{required: true, message: '请输入名称'}], '')).toBe('请输入名称')
        expect(await validateRules([{required: true}], 0)).toBe('')
    })

    it('非必填且为空时跳过其余检查', async () => {
        expect(await validateRules([{min: 3, type: 'email'}], '')).toBe('')
    })

    it('类型、长度、大小、正则', async () => {
        expect(await validateRules([{type: 'email'}], 'a@b')).toBe('输入有误')
        expect(await validateRules([{type: 'email'}], 'a@b.cn')).toBe('')
        expect(await validateRules([{min: 3, message: '太短'}], 'ab')).toBe('太短')
        expect(await validateRules([{max: 2}], [1, 2, 3])).toBe('输入有误')
        expect(await validateRules([{min: 1, max: 10}], 5)).toBe('')
        expect(await validateRules([{len: 6}], '12345')).toBe('输入有误')
        const pattern = /^\d+$/g
        expect(await validateRules([{pattern}], '123')).toBe('')
        expect(await validateRules([{pattern}], '123')).toBe('')
        expect(await validateRules([{pattern}], '12a')).toBe('输入有误')
    })

    it('自定义校验：返回文字、false、Promise、抛错', async () => {
        expect(await validateRules([{validator: () => '重名了'}], 'x')).toBe('重名了')
        expect(await validateRules([{validator: () => false, message: '不行'}], 'x')).toBe('不行')
        expect(await validateRules([{validator: () => true}], 'x')).toBe('')
        expect(await validateRules([{validator: async () => undefined}], 'x')).toBe('')
        expect(await validateRules([{validator: () => Promise.reject(new Error('接口说不行'))}], 'x')).toBe('接口说不行')
        expect(await validateRules([{validator: () => Promise.reject(), message: '不行'}], 'x')).toBe('不行')
    })

    it('写了 validator 时不再检查同一条里的 required', async () => {
        expect(await validateRules([{required: true, validator: () => ''}], '')).toBe('')
    })

    it('返回第一条不通过的提示', async () => {
        expect(await validateRules([{required: true, message: 'a'}, {min: 3, message: 'b'}], 'x')).toBe('b')
    })
})

describe('matchTrigger', () => {
    it('不写 trigger 的规则总是触发；提交时所有规则都触发', () => {
        expect(matchTrigger({}, 'blur')).toBe(true)
        expect(matchTrigger({trigger: 'change'}, 'blur')).toBe(false)
        expect(matchTrigger({trigger: ['change', 'blur']}, 'blur')).toBe(true)
        expect(matchTrigger({trigger: 'change'})).toBe(true)
    })
})

describe('isEmptyValue', () => {
    it('0 和 false 不算空', () => {
        expect(isEmptyValue(0)).toBe(false)
        expect(isEmptyValue(false)).toBe(false)
    })
})

describe('路径读写', () => {
    it('支持 a.b 与 list.0.name', () => {
        const data = {a: {b: 1}, list: [{name: 'x'}], top: 0}
        expect(getByPath(data, 'a.b')).toBe(1)
        expect(getByPath(data, 'list.0.name')).toBe('x')
        expect(getByPath(data, 'a.c.d')).toBeUndefined()
        setByPath(data, 'list.0.name', 'y')
        setByPath(data, 'top', 2)
        setByPath(data, 'missing.key', 3)
        expect(data.list[0]!.name).toBe('y')
        expect(data.top).toBe(2)
        expect(data).not.toHaveProperty('missing')
    })
})
