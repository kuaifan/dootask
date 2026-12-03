import {describe, expect, it} from 'vitest'
import {serializeQuery} from './query'

describe('serializeQuery', () => {
    it('基本类型、null、空字符串、undefined', () => {
        expect(serializeQuery({a: 1, b: 'x y', c: null, d: '', e: undefined, f: true})).toBe('a=1&b=x%20y&c=&d&f=true')
    })

    it('数组与嵌套对象', () => {
        expect(serializeQuery({ids: [1, 2]})).toBe('ids[]=1&ids[]=2')
        expect(serializeQuery({where: {name: 'a', tags: ['x']}})).toBe('where[name]=a&where[tags][]=x')
        expect(serializeQuery({list: [{id: 1}, {id: 2}]})).toBe('list[0][id]=1&list[1][id]=2')
    })
})
