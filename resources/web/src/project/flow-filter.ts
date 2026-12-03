/**
 * 项目页的任务筛选：按工作流状态、标签、负责人筛
 * - 同组内为「或」，跨组为「且」
 * - 状态 -1 表示未计划（没有开始时间）
 * - 负责人只列有任务的成员（已选中的保留），我排第一，超过 10 人显示搜索框
 */
import {$L} from '@/i18n'
import {flowTone} from '@/task/flow-tone'
import type {Task} from '@/task/types'

export interface FlowFilter {
    flows: number[]
    tags: string[]
    users: number[]
}

export type FlowFilterKey = keyof FlowFilter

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
    return {flows: [], tags: [], users: []}
}

export function flowFilterCount(filter: FlowFilter): number {
    return filter.flows.length + filter.tags.length + filter.users.length
}

export function matchesFlowFilter(task: Task, filter: FlowFilter): boolean {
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
export function filterTrigger(groups: FilterGroup[], selected: FlowFilter, tasks: Task[]): FilterTrigger {
    const total = flowFilterCount(selected)
    if (total === 0) {
        return {title: `${$L('全部')} (${tasks.length})`, active: false}
    }
    if (total === 1) {
        const group = groups.find(({key}) => selected[key].length > 0)
        const item = group?.sections.flatMap(({items}) => items).find(({value}) => value === selected[group.key][0])
        if (item) {
            const title = `${item.label} (${item.count})`
            return item.status ? {title, active: false, status: item.status, tone: item.tone} : {title, active: true, dot: item.dot}
        }
    }
    const parts = groups.filter(({key}) => selected[key].length > 0).map(({key, title}) => `${title}·${selected[key].length}`)
    const count = tasks.filter(task => matchesFlowFilter(task, selected)).length
    return {title: `${parts.join(' / ')} (${count})`, active: true}
}

/** 勾选 / 取消一项 */
export function toggleFilter(filter: FlowFilter, key: FlowFilterKey, value: number | string, checked: boolean): FlowFilter {
    const values = (filter[key] as Array<number | string>).filter(item => item !== value)
    if (checked) {
        values.push(value)
    }
    return {...filter, [key]: values}
}
