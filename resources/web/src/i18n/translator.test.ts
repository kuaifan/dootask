import {describe, expect, it} from 'vitest'
import {createTranslator, stripContextKey} from './translator'

const keys = [
    '保存',
    '共(%T1)条',
    '(%T1)把任务移到了(%M2)',
    '进行中',
    '[weekday].一',
    '一',
    '未翻译',
]
const en = [
    'Save',
    '(%T1) items in total',
    '(%T1) moved the task to (%M2)',
    'In progress',
    'Mon',
    'One',
    '',
]

describe('createTranslator', () => {
    const $L = createTranslator(keys, en)

    it('普通文案查表', () => {
        expect($L('保存')).toBe('Save')
    })

    it('查不到或未翻译时显示原文', () => {
        expect($L('没有登记')).toBe('没有登记')
        expect($L('未翻译')).toBe('未翻译')
    })

    it('(%T) 参数原样代入，(%M) 参数再翻译一次', () => {
        expect($L('共(*)条', 5)).toBe('5 items in total')
        expect($L('(*)把任务移到了(*)', '小明', '进行中')).toBe('小明 moved the task to In progress')
    })

    it('参数化文案没有译文时按顺序替换 (*)', () => {
        expect($L('第(*)页，共(*)页', 2, 9)).toBe('第2页，共9页')
    })

    it('参数化文案不带参数时返回译文模板，参数位为 (*)', () => {
        expect($L('共(*)条')).toBe('(*) items in total')
        expect($L('第(*)页')).toBe('第(*)页')
    })

    it('null / undefined 参数替换为空', () => {
        expect($L('共(*)条', null)).toBe(' items in total')
        expect($L('第(*)页', undefined)).toBe('第页')
    })

    it('上下文键优先完整匹配，否则退回去掉前缀的原文', () => {
        expect($L('[weekday].一')).toBe('Mon')
        expect($L('[task_unit].一')).toBe('One')
        expect($L('[task_unit].个')).toBe('个')
    })

    it('中文语言包为空时显示原文', () => {
        const zh = createTranslator(keys, keys.map(() => ''))
        expect(zh('保存')).toBe('保存')
        expect(zh('共(*)条', 3)).toBe('共3条')
    })
})

describe('stripContextKey', () => {
    it('只去掉合法的上下文前缀', () => {
        expect(stripContextKey('[weekday].一')).toBe('一')
        expect(stripContextKey('[Weekday].一')).toBe('[Weekday].一')
        expect(stripContextKey('普通文案')).toBe('普通文案')
    })
})
