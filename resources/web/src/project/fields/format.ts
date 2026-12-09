/**
 * 任务自定义字段纯函数：值判空、必填校验、默认值解析、格式化、搜索与筛选匹配
 */
import {$L} from '@/i18n'
import type {Task} from '@/task/types'
import {dayjs} from '@/utils/dayjs'
import type {FieldOption, ProjectField} from './types'

export function taskFieldValue(task: Pick<Task, 'custom_fields'>, fieldId: number): unknown {
    const map = task.custom_fields
    if (!map || typeof map !== 'object') {
        return undefined
    }
    const raw = map[String(fieldId)] ?? (map as Record<number, unknown>)[fieldId]
    return raw === undefined ? null : raw
}

export function isFieldValueEmpty(field: Pick<ProjectField, 'type'>, value: unknown): boolean {
    if (value === null || value === undefined) {
        return true
    }
    if (field.type === 'checkbox') {
        return false
    }
    if (typeof value === 'string') {
        return value.trim() === ''
    }
    if (Array.isArray(value)) {
        return value.length === 0
    }
    return false
}

export function satisfiesFieldRequired(field: Pick<ProjectField, 'type' | 'is_required'>, value: unknown): boolean {
    if (!field.is_required) {
        return true
    }
    if (field.type === 'checkbox') {
        return value === true
    }
    return !isFieldValueEmpty(field, value)
}

export function fieldOptionMap(field: Pick<ProjectField, 'config'>): Map<string, FieldOption> {
    const map = new Map<string, FieldOption>()
    for (const option of field.config?.options ?? []) {
        if (option?.id) {
            map.set(option.id, option)
        }
    }
    return map
}

export function resolveFieldOptions(field: Pick<ProjectField, 'type' | 'config'>, value: unknown): FieldOption[] {
    if (field.type !== 'select' && field.type !== 'multi_select') {
        return []
    }
    const map = fieldOptionMap(field)
    const ids = Array.isArray(value) ? value : value ? [value] : []
    const result: FieldOption[] = []
    for (const item of ids) {
        const opt = map.get(String(item))
        if (opt) {
            result.push(opt)
        }
    }
    return result
}

export function formatNumberValue(field: Pick<ProjectField, 'config'>, value: unknown): string {
    if (value === null || value === undefined || value === '') {
        return ''
    }
    const num = Number(value)
    if (Number.isNaN(num)) {
        return String(value)
    }
    const precision = field.config?.precision ?? 0
    const text = precision > 0 ? num.toFixed(precision) : String(num)
    const unit = field.config?.unit?.trim() ?? ''
    if (!unit) {
        return text
    }
    return field.config?.unit_position === 'prefix' ? `${unit}${text}` : `${text}${unit}`
}

export function formatFieldText(
    field: Pick<ProjectField, 'type' | 'config'>,
    value: unknown,
    nickname?: (userid: number) => string | undefined,
): string {
    if (isFieldValueEmpty(field, value)) {
        return ''
    }
    switch (field.type) {
        case 'number':
            return formatNumberValue(field, value)
        case 'select':
        case 'multi_select':
            return resolveFieldOptions(field, value).map(opt => opt.label).join('、')
        case 'user': {
            const ids = (Array.isArray(value) ? value : [value]).map(Number).filter(id => id > 0)
            return ids.map(id => nickname?.(id) || `#${id}`).join('、')
        }
        case 'checkbox':
            return value === true ? $L('是') : $L('否')
        default:
            return String(value)
    }
}

/**
 * 解析新建任务时前端表单的初始默认值
 */
export function resolveClientDefaultValue(field: ProjectField, projectMemberIds?: Set<number>): unknown {
    const raw = field.default_value
    if (raw === null || raw === undefined || raw === '') {
        return field.type === 'multi_select' || field.type === 'user' ? [] : field.type === 'checkbox' ? false : null
    }
    if (field.type === 'date' && raw === 'today') {
        return dayjs().format(field.config?.include_time ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD')
    }
    if (field.type === 'select') {
        const map = fieldOptionMap(field)
        return map.has(String(raw)) ? String(raw) : null
    }
    if (field.type === 'multi_select') {
        const map = fieldOptionMap(field)
        return (Array.isArray(raw) ? raw : [raw]).map(String).filter(id => map.has(id))
    }
    if (field.type === 'user') {
        let ids = (Array.isArray(raw) ? raw : [raw]).map(Number).filter(id => id > 0)
        if ((field.config?.scope ?? 'project') === 'project' && projectMemberIds && projectMemberIds.size > 0) {
            ids = ids.filter(id => projectMemberIds.has(id))
        }
        if (!field.config?.multiple && ids.length > 1) {
            ids = [ids[0]!]
        }
        return ids
    }
    if (field.type === 'checkbox') {
        return Boolean(raw)
    }
    return raw
}

/** 判断字段是否支持在项目筛选器里筛选 */
export function isFilterableField(field: ProjectField): boolean {
    return field.type === 'select' || field.type === 'multi_select' || field.type === 'user' || field.type === 'checkbox'
}

/** 判断字段是否支持在表格表头排序 */
export function isSortableField(field: ProjectField): boolean {
    return field.type === 'number'
        || field.type === 'date'
        || field.type === 'select'
        || field.type === 'checkbox'
        || field.type === 'text'
}

/**
 * 比较两个任务在指定自定义字段上的排序先后（空值始终沉底，不随升降序颠倒）
 */
export function compareCustomFieldValues(field: ProjectField, a: Task, b: Task, direction: 'asc' | 'desc'): number {
    const va = taskFieldValue(a, field.id)
    const vb = taskFieldValue(b, field.id)
    const emptyA = isFieldValueEmpty(field, va)
    const emptyB = isFieldValueEmpty(field, vb)
    if (emptyA && emptyB) {
        return 0
    }
    if (emptyA) {
        return 1
    }
    if (emptyB) {
        return -1
    }
    let diff = 0
    if (field.type === 'number') {
        diff = Number(va) - Number(vb)
    } else if (field.type === 'date') {
        diff = dayjs(String(va)).valueOf() - dayjs(String(vb)).valueOf()
    } else if (field.type === 'select') {
        const options = field.config?.options ?? []
        const idxA = options.findIndex(opt => opt.id === String(va))
        const idxB = options.findIndex(opt => opt.id === String(vb))
        const rankA = idxA >= 0 ? idxA : Number.MAX_SAFE_INTEGER
        const rankB = idxB >= 0 ? idxB : Number.MAX_SAFE_INTEGER
        diff = rankA - rankB
    } else if (field.type === 'checkbox') {
        diff = (va === true ? 1 : 0) - (vb === true ? 1 : 0)
    } else {
        diff = String(va).localeCompare(String(vb), undefined, {numeric: true})
    }
    if (Number.isNaN(diff)) {
        diff = 0
    }
    return direction === 'asc' ? diff : -diff
}

/**
 * 计算数字类型自定义字段在一组主任务中的分组小计（格式化后输出，无有效值返回空串）
 */
export function sumNumericField(field: ProjectField, tasks: readonly Task[]): string {
    if (field.type !== 'number') {
        return ''
    }
    let total = 0
    let count = 0
    for (const task of tasks) {
        if (task.parent_id > 0) {
            continue
        }
        const raw = taskFieldValue(task, field.id)
        if (raw === null || raw === undefined || raw === '') {
            continue
        }
        const num = Number(raw)
        if (Number.isNaN(num)) {
            continue
        }
        total += num
        count++
    }
    if (count === 0) {
        return ''
    }
    const precision = field.config?.precision ?? 0
    const rounded = Number(total.toFixed(precision))
    return formatNumberValue(field, rounded)
}

/**
 * 校验任务是否匹配本地关键词搜索（文本/多行/URL/单多选显示文案）
 */
export function matchesCustomFieldsSearch(task: Task, fields: ProjectField[], keyword: string): boolean {
    const lower = keyword.trim().toLowerCase()
    if (!lower || fields.length === 0 || task.parent_id > 0) {
        return false
    }
    for (const field of fields) {
        const val = taskFieldValue(task, field.id)
        if (isFieldValueEmpty(field, val)) {
            continue
        }
        if (field.type === 'text' || field.type === 'textarea' || field.type === 'url' || field.type === 'date') {
            if (String(val).toLowerCase().includes(lower)) {
                return true
            }
        } else if (field.type === 'select' || field.type === 'multi_select') {
            if (resolveFieldOptions(field, val).some(opt => opt.label.toLowerCase().includes(lower))) {
                return true
            }
        } else if (field.type === 'number') {
            if (formatNumberValue(field, val).toLowerCase().includes(lower)) {
                return true
            }
        }
    }
    return false
}

/**
 * 校验任务是否匹配自定义字段筛选条件（组内或、跨组且）
 */
export function matchesCustomFieldsFilter(
    task: Task,
    fields: ProjectField[],
    selected: Record<number, Array<string | number>>,
): boolean {
    const entries = Object.entries(selected).filter(([, vals]) => vals.length > 0)
    if (entries.length === 0) {
        return true
    }
    if (task.parent_id > 0) {
        return false
    }
    const fieldMap = new Map(fields.map(field => [field.id, field]))
    for (const [idStr, picked] of entries) {
        const field = fieldMap.get(Number(idStr))
        if (!field) {
            continue
        }
        const val = taskFieldValue(task, field.id)
        if (field.type === 'select') {
            if (!val || !picked.includes(String(val))) {
                return false
            }
        } else if (field.type === 'multi_select') {
            const list = Array.isArray(val) ? val.map(String) : []
            if (!list.some(item => picked.includes(item))) {
                return false
            }
        } else if (field.type === 'user') {
            const list = Array.isArray(val) ? val.map(Number) : []
            if (!list.some(item => picked.includes(item))) {
                return false
            }
        } else if (field.type === 'checkbox') {
            const key = val === true ? 'true' : 'false'
            if (!picked.includes(key)) {
                return false
            }
        }
    }
    return true
}
