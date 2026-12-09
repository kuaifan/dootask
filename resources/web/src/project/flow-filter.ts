/**
 * 项目页的任务筛选：按工作流状态、标签、负责人筛
 * - 同组内为「或」，跨组为「且」
 * - 状态 -1 表示未计划（没有开始时间）
 * - 负责人只列有任务的成员（已选中的保留），我排第一，超过 10 人显示搜索框
 */
import {$L} from '@/i18n'
import {flowTone} from '@/task/flow-tone'
import type {Task} from '@/task/types'
import {isFilterableField, matchesCustomFieldsFilter, taskFieldValue} from './fields/format'
import type {ProjectField} from './fields/types'

export interface FlowFilter {
    flows: number[]
    tags: string[]
    users: number[]
    /** 自定义字段筛选：field_id -> 选中的选项 / 成员 / 'true'|'false' */
    customFields?: Record<number, Array<string | number>>
}

export type CustomFieldFilterKey = `cf_${number}`
export type FlowFilterKey = 'flows' | 'tags' | 'users' | CustomFieldFilterKey

/** project/flow/list 返回的工作流 */
export interface ProjectFlow {
    id: number
    name: string
    project_flow_item: Array<{id: number, name: string, status: string, color?: string | null}>
}

export interface FilterItem {
    value: number | string
    label: string
    count: number
    /** 工作流状态 */
    status?: string
    /** 状态的颜色（自定义颜色或状态色） */
    tone?: string
    /** 标签颜色 */
    dot?: string
    userid?: number
}

export interface FilterGroup {
    key: FlowFilterKey
    title: string
    searchable: boolean
    sections: Array<{title: string, items: FilterItem[]}>
}

/** 负责人超过这么多人显示搜索框 */
const SEARCH_THRESHOLD = 10

export const UNPLANNED = -1

export function emptyFlowFilter(): FlowFilter {
    return {flows: [], tags: [], users: [], customFields: {}}
}

export function isCustomFieldKey(key: FlowFilterKey): key is CustomFieldFilterKey {
    return key.startsWith('cf_')
}

export function customFieldIdOf(key: CustomFieldFilterKey): number {
    return Number(key.slice(3))
}

export function selectedForGroup(filter: FlowFilter, key: FlowFilterKey): Array<string | number> {
    if (isCustomFieldKey(key)) {
        return filter.customFields?.[customFieldIdOf(key)] ?? []
    }
    return filter[key]
}

export function flowFilterCount(filter: FlowFilter): number {
    const customCount = Object.values(filter.customFields ?? {}).reduce((sum, list) => sum + list.length, 0)
    return filter.flows.length + filter.tags.length + filter.users.length + customCount
}

export function matchesFlowFilter(task: Task, filter: FlowFilter, fields: ProjectField[] = []): boolean {
    const {flows, tags, users} = filter
    if (flows.length > 0 && !flows.includes(task.flow_item_id ?? 0) && !(flows.includes(UNPLANNED) && !task.start_at)) {
        return false
    }
    if (tags.length > 0 && !(task.task_tag ?? []).some(({name}) => tags.includes(name))) {
        return false
    }
    if (users.length > 0 && !(task.task_user ?? []).some(({userid, owner}) => owner && users.includes(userid))) {
        return false
    }
    if (filter.customFields && Object.keys(filter.customFields).length > 0) {
        if (!matchesCustomFieldsFilter(task, fields, filter.customFields)) {
            return false
        }
    }
    return true
}

export interface FilterSource {
    flows: ProjectFlow[]
    /** 项目的全部任务（不含归档） */
    tasks: Task[]
    /** 项目成员 */
    members: number[]
    nickname: (userid: number) => string | undefined
    selected: FlowFilter
    /** 显示已完成任务（不显示时负责人的任务数不算已完成的） */
    completedTask: boolean
    myId: number
    /** 项目有效的自定义字段 */
    fields?: ProjectField[]
}

export function buildFilterGroups(source: FilterSource): FilterGroup[] {
    const {flows, tasks, members, nickname, selected, completedTask, myId} = source
    const groups: FilterGroup[] = []

    const flowSections: FilterGroup['sections'] = [{
        title: '',
        items: [{value: UNPLANNED, label: $L('未计划'), count: tasks.filter(task => !task.start_at && !task.complete_at).length}],
    }]
    for (const flow of flows) {
        flowSections.push({
            title: flows.length > 1 ? flow.name : '',
            items: flow.project_flow_item.map(item => ({
                value: item.id,
                label: item.name,
                count: tasks.filter(task => task.flow_item_id === item.id).length,
                status: item.status,
                tone: flowTone(item.status, item.color),
            })),
        })
    }
    groups.push({key: 'flows', title: $L('状态'), searchable: false, sections: flowSections})

    const tags = new Map<string, string>()
    for (const task of tasks) {
        for (const tag of task.task_tag ?? []) {
            if (!tags.has(tag.name)) {
                tags.set(tag.name, tag.color ?? '')
            }
        }
    }
    if (tags.size > 0) {
        groups.push({
            key: 'tags',
            title: $L('标签'),
            searchable: false,
            sections: [{
                title: '',
                items: [...tags].map(([name, color]) => ({
                    value: name,
                    label: name,
                    count: tasks.filter(task => task.task_tag?.some(tag => tag.name === name)).length,
                    dot: color,
                })),
            }],
        })
    }

    const users = members.map(userid => ({
        value: userid,
        label: nickname(userid) ?? '',
        userid,
        count: tasks.filter(task => (completedTask || !task.complete_at) && task.task_user?.some(user => user.userid === userid && user.owner)).length,
    })).filter(item => item.userid > 0 && (item.count > 0 || selected.users.includes(item.userid)))
    if (users.length > 0) {
        users.sort((a, b) => Number(b.userid === myId) - Number(a.userid === myId))
        groups.push({key: 'users', title: $L('负责人'), searchable: users.length > SEARCH_THRESHOLD, sections: [{title: '', items: users}]})
    }

    // 自定义字段筛选分组（单选 / 多选 / 成员 / 复选框）
    const mainTasks = tasks.filter(task => task.parent_id === 0)
    for (const field of source.fields ?? []) {
        if (!field.enabled || !isFilterableField(field)) {
            continue
        }
        const key: CustomFieldFilterKey = `cf_${field.id}`
        const picked = selected.customFields?.[field.id] ?? []
        let items: FilterItem[] = []
        if (field.type === 'select' || field.type === 'multi_select') {
            items = (field.config?.options ?? []).map(opt => ({
                value: opt.id,
                label: opt.label,
                dot: opt.color || '',
                count: mainTasks.filter(task => {
                    const val = taskFieldValue(task, field.id)
                    return field.type === 'select' ? val === opt.id : Array.isArray(val) && val.includes(opt.id)
                }).length,
            }))
        } else if (field.type === 'checkbox') {
            items = [
                {
                    value: 'true',
                    label: $L('是'),
                    count: mainTasks.filter(task => taskFieldValue(task, field.id) === true).length,
                },
                {
                    value: 'false',
                    label: $L('否'),
                    count: mainTasks.filter(task => taskFieldValue(task, field.id) !== true).length,
                },
            ]
        } else if (field.type === 'user') {
            const seen = new Set<number>()
            for (const task of mainTasks) {
                const val = taskFieldValue(task, field.id)
                if (Array.isArray(val)) {
                    for (const uid of val) {
                        if (Number(uid) > 0) {
                            seen.add(Number(uid))
                        }
                    }
                }
            }
            for (const uid of picked) {
                if (Number(uid) > 0) {
                    seen.add(Number(uid))
                }
            }
            items = [...seen].map(userid => ({
                value: userid,
                label: nickname(userid) ?? `#${userid}`,
                userid,
                count: mainTasks.filter(task => {
                    const val = taskFieldValue(task, field.id)
                    return Array.isArray(val) && val.map(Number).includes(userid)
                }).length,
            }))
        }
        if (items.length > 0) {
            groups.push({key, title: field.name, searchable: false, sections: [{title: '', items}]})
        }
    }
    return groups
}

/** 按关键词筛选可搜索分组的选项（去掉空的小节） */
export function searchGroup(group: FilterGroup, keyword: string): FilterGroup['sections'] {
    const text = keyword.trim().toLowerCase()
    if (!group.searchable || !text) {
        return group.sections
    }
    return group.sections
        .map(section => ({...section, items: section.items.filter(item => item.label.toLowerCase().includes(text))}))
        .filter(section => section.items.length > 0)
}

export interface FilterTrigger {
    title: string
    /** 选中了筛选（不是单个状态时高亮） */
    active: boolean
    status?: string
    tone?: string
    dot?: string
}

/** 筛选按钮：未筛选「全部 (N)」，只选了一项显示这一项，多项显示「状态·2 / 标签·1 (N)」 */
export function filterTrigger(groups: FilterGroup[], selected: FlowFilter, tasks: Task[], fields: ProjectField[] = []): FilterTrigger {
    const total = flowFilterCount(selected)
    if (total === 0) {
        return {title: `${$L('全部')} (${tasks.length})`, active: false}
    }
    if (total === 1) {
        const group = groups.find(({key}) => selectedForGroup(selected, key).length > 0)
        const firstVal = group ? selectedForGroup(selected, group.key)[0] : undefined
        const item = group?.sections.flatMap(({items}) => items).find(({value}) => value === firstVal)
        if (item) {
            const title = `${item.label} (${item.count})`
            return item.status ? {title, active: false, status: item.status, tone: item.tone} : {title, active: true, dot: item.dot}
        }
    }
    const parts = groups
        .filter(({key}) => selectedForGroup(selected, key).length > 0)
        .map(({key, title}) => `${title}·${selectedForGroup(selected, key).length}`)
    const count = tasks.filter(task => matchesFlowFilter(task, selected, fields)).length
    return {title: `${parts.join(' / ')} (${count})`, active: true}
}

/** 勾选 / 取消一项 */
export function toggleFilter(filter: FlowFilter, key: FlowFilterKey, value: number | string, checked: boolean): FlowFilter {
    if (isCustomFieldKey(key)) {
        const fieldId = customFieldIdOf(key)
        const current = filter.customFields?.[fieldId] ?? []
        const next = current.filter(item => item !== value)
        if (checked) {
            next.push(value)
        }
        const customFields = {...(filter.customFields ?? {})}
        if (next.length > 0) {
            customFields[fieldId] = next
        } else {
            delete customFields[fieldId]
        }
        return {...filter, customFields}
    }
    const values = (filter[key] as Array<number | string>).filter(item => item !== value)
    if (checked) {
        values.push(value)
    }
    return {...filter, [key]: values}
}

/** 清除某个分组（不传 key 时清空全部） */
export function clearFilterGroup(filter: FlowFilter, key?: FlowFilterKey): FlowFilter {
    if (!key) {
        return emptyFlowFilter()
    }
    if (isCustomFieldKey(key)) {
        const customFields = {...(filter.customFields ?? {})}
        delete customFields[customFieldIdOf(key)]
        return {...filter, customFields}
    }
    return {...filter, [key]: []}
}
