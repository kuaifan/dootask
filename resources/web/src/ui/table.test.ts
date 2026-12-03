import {describe, expect, it} from 'vitest'
import {cellValue, cellWidthStyle, compareValue, cssSize, type TableColumn} from './table'

interface Item {
    name: string
    size?: number
}

describe('compareValue', () => {
    it('空值排在前面', () => {
        expect(compareValue(undefined, 1)).toBe(-1)
        expect(compareValue('', 'a')).toBe(-1)
        expect(compareValue(1, null)).toBe(1)
    })

    it('数字按大小，字符串按自然顺序', () => {
        expect(compareValue(10, 9)).toBeGreaterThan(0)
        expect(compareValue('文件2', '文件10')).toBeLessThan(0)
        expect(compareValue('a', 'a')).toBe(0)
    })
})

describe('cellValue', () => {
    it('默认取 row[key]，有 value 时用 value', () => {
        const row: Item = {name: '周报', size: 3}
        expect(cellValue(row, {key: 'name'})).toBe('周报')
        expect(cellValue(row, {key: 'size', value: item => `${item.size} KB`})).toBe('3 KB')
    })
})

describe('cssSize', () => {
    it('数字为 px，字符串原样，空为 undefined', () => {
        expect(cssSize(260)).toBe('260px')
        expect(cssSize('50vh')).toBe('50vh')
        expect(cssSize('')).toBeUndefined()
        expect(cssSize(undefined)).toBeUndefined()
    })
})

describe('cellWidthStyle', () => {
    const fixed: TableColumn<Item> = {key: 'a', width: 64}
    const flexible: TableColumn<Item> = {key: 'b', minWidth: 120, maxWidth: 300}
    const ellipsis: TableColumn<Item> = {key: 'c', ellipsis: true, minWidth: 160}

    it('拖动过的列定死宽度', () => {
        expect(cellWidthStyle(flexible, 200, true)).toEqual({width: '200px', minWidth: '200px', maxWidth: '200px'})
    })

    it('定宽列宽度兼作最小宽度', () => {
        expect(cellWidthStyle(fixed, undefined, false)).toEqual({minWidth: '64px'})
        expect(cellWidthStyle(fixed, undefined, true)).toEqual({minWidth: '64px'})
    })

    it('弹性列与省略列的内容单元格不参与撑宽', () => {
        expect(cellWidthStyle(flexible, undefined, false)).toEqual({minWidth: '120px', maxWidth: '300px'})
        expect(cellWidthStyle(flexible, undefined, true)).toEqual({width: 0, minWidth: '100%'})
        expect(cellWidthStyle(ellipsis, undefined, true)).toEqual({width: 0, minWidth: '100%'})
        expect(cellWidthStyle({...ellipsis, width: 200}, undefined, true)).toEqual({width: '200px'})
    })
})
