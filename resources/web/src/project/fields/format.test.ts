import {describe, expect, it} from 'vitest'
import type {Task} from '@/task/types'
import {
    compareCustomFieldValues,
    formatNumberValue,
    isFieldValueEmpty,
    isSortableField,
    matchesCustomFieldsFilter,
    matchesCustomFieldsSearch,
    resolveClientDefaultValue,
    satisfiesFieldRequired,
    sumNumericField,
} from './format'
import type {ProjectField} from './types'

function makeField(partial: Partial<ProjectField> & {id: number, type: ProjectField['type']}): ProjectField {
    return {
        project_id: 1,
        scope: 'project',
        name: '字段',
        config: {},
        default_value: null,
        is_required: false,
        show_in_card: false,
        show_in_table: true,
        sort: 1,
        userid: 1,
        enabled: true,
        readonly: false,
        ...partial,
    }
}

function makeTask(customFields: Record<string, unknown> = {}): Task {
    return {
        id: 10,
        parent_id: 0,
        project_id: 1,
        column_id: 1,
        name: '测试任务',
        custom_fields: customFields,
    }
}

describe('project/fields/format', () => {
    it('判空与必填规则', () => {
        const textField = makeField({id: 1, type: 'text', is_required: true})
        expect(isFieldValueEmpty(textField, '')).toBe(true)
        expect(satisfiesFieldRequired(textField, '   ')).toBe(false)
        expect(satisfiesFieldRequired(textField, 'abc')).toBe(true)

        const checkField = makeField({id: 2, type: 'checkbox', is_required: true})
        expect(isFieldValueEmpty(checkField, false)).toBe(false)
        expect(satisfiesFieldRequired(checkField, false)).toBe(false)
        expect(satisfiesFieldRequired(checkField, true)).toBe(true)
    })

    it('数字格式化（精度 + 前后缀单位）', () => {
        const hours = makeField({id: 1, type: 'number', config: {precision: 1, unit: 'h', unit_position: 'suffix'}})
        expect(formatNumberValue(hours, 3.5)).toBe('3.5h')

        const money = makeField({id: 2, type: 'number', config: {precision: 2, unit: '¥', unit_position: 'prefix'}})
        expect(formatNumberValue(money, 120)).toBe('¥120.00')
    })

    it('默认值解析：成员按项目过滤、日期支持 today', () => {
        const userField = makeField({
            id: 1,
            type: 'user',
            config: {multiple: true, scope: 'project'},
            default_value: [101, 102, 103],
        })
        expect(resolveClientDefaultValue(userField, new Set([102, 104]))).toEqual([102])

        const dateField = makeField({id: 2, type: 'date', config: {include_time: false}, default_value: 'today'})
        expect(String(resolveClientDefaultValue(dateField))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })

    it('搜索与筛选匹配', () => {
        const selectField = makeField({
            id: 1,
            type: 'select',
            config: {options: [{id: 'opt_bug', label: '缺陷'}, {id: 'opt_feat', label: '新需求'}]},
        })
        const multiField = makeField({
            id: 2,
            type: 'multi_select',
            config: {options: [{id: 'ios', label: 'iOS'}, {id: 'web', label: 'Web'}]},
        })
        const checkField = makeField({id: 3, type: 'checkbox'})
        const fields = [selectField, multiField, checkField]
        const task = makeTask({1: 'opt_bug', 2: ['ios', 'web'], 3: true})

        expect(matchesCustomFieldsSearch(task, fields, '缺陷')).toBe(true)
        expect(matchesCustomFieldsSearch(task, fields, 'web')).toBe(true)
        expect(matchesCustomFieldsSearch(task, fields, '不存在')).toBe(false)

        expect(matchesCustomFieldsFilter(task, fields, {1: ['opt_bug'], 2: ['ios'], 3: ['true']})).toBe(true)
        expect(matchesCustomFieldsFilter(task, fields, {1: ['opt_feat']})).toBe(false)
        expect(matchesCustomFieldsFilter(task, fields, {3: ['false']})).toBe(false)
    })

    it('表格自定义字段排序（空值沉底）与数值分组小计', () => {
        const numField = makeField({id: 1, type: 'number', config: {precision: 1, unit: 'h', unit_position: 'suffix'}})
        const selectField = makeField({
            id: 2,
            type: 'select',
            config: {options: [{id: 'p1', label: '高'}, {id: 'p2', label: '低'}]},
        })
        expect(isSortableField(numField)).toBe(true)
        expect(isSortableField(selectField)).toBe(true)
        expect(isSortableField(makeField({id: 3, type: 'multi_select'}))).toBe(false)

        const t1 = makeTask({1: 2.5, 2: 'p2'})
        const t2 = makeTask({1: 10.1, 2: 'p1'})
        const tEmpty = makeTask({})
        const subTask: Task = {...makeTask({1: 99}), id: 11, parent_id: 10}

        const asc = [t2, tEmpty, t1].sort((a, b) => compareCustomFieldValues(numField, a, b, 'asc'))
        expect(asc).toEqual([t1, t2, tEmpty])

        const desc = [t1, tEmpty, t2].sort((a, b) => compareCustomFieldValues(numField, a, b, 'desc'))
        expect(desc).toEqual([t2, t1, tEmpty])

        const byOpt = [t1, tEmpty, t2].sort((a, b) => compareCustomFieldValues(selectField, a, b, 'asc'))
        expect(byOpt).toEqual([t2, t1, tEmpty])

        // 子任务不计入分组小计
        expect(sumNumericField(numField, [t1, t2, tEmpty, subTask])).toBe('12.6h')
        expect(sumNumericField(numField, [tEmpty])).toBe('')
    })
})
