import {describe, expect, it} from 'vitest'
import {canonicalMind, mindContent} from './mind'

describe('mindContent', () => {
    it('空内容补默认节点、主题、模板', () => {
        const content = mindContent({}, '默认节点')
        expect(content.root.data.text).toBe('默认节点')
        expect(content.root.children).toEqual([])
        expect(content.theme).toBe('fresh-blue')
        expect(content.template).toBe('default')
    })

    it('已有内容原样保留', () => {
        const root = {data: {id: 'a', text: '根'}, children: [{data: {text: '子'}}]}
        expect(mindContent({root, theme: 'wire', template: 'right', version: '1'}, 'x')).toEqual({root, theme: 'wire', template: 'right', version: '1'})
    })
})

describe('canonicalMind', () => {
    it('忽略键顺序、顶层 version 与节点 created，真正改动才不同', () => {
        const sent = {
            root: {data: {id: 'abc', text: '默认节点'}, children: []},
            theme: 'fresh-blue',
            template: 'default',
        }
        const echoed = {
            template: 'default',
            version: '1.4.43',
            theme: 'fresh-blue',
            root: {children: [], data: {created: 1700000000000, text: '默认节点', id: 'abc'}},
        }
        expect(canonicalMind(sent)).toBe(canonicalMind(echoed))

        const edited = {
            ...echoed,
            root: {children: [], data: {created: 1700000000000, text: '改过的节点', id: 'abc'}},
        }
        expect(canonicalMind(sent)).not.toBe(canonicalMind(edited))
    })
})
