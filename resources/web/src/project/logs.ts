/**
 * 项目 / 任务动态（project/log/lists）：按日期、再按操作人分组；record 里的改动解析成可渲染的片段
 */
import type {TaskTag} from '@/task/types'

export interface ProjectLogRecord {
    tags?: TaskTag[]
    link?: {title: string, url: string}
    userid?: number | string | Array<number | string>
    change?: unknown
    /** 工作流变更：flow_item_name 为 "status|name|color" */
    flow?: {flow_item_name?: string}
    subtask?: {id: number, parent_id: number, name: string}
    [key: string]: unknown
}

export interface ProjectLog {
    id: number
    userid: number
    detail: string
    ymd: string
    created_at?: string
    time: {ymd: string, week: string, segment: string, hi: string}
    record?: ProjectLogRecord | unknown[] | null
    project_task?: {id: number, name: string, parent_id?: number} | null
}

export interface LogDay {
    key: string
    ymd: string
    users: Array<{userid: number, logs: ProjectLog[]}>
}

/** 追加一页动态到分组里（同一天、同一个人的合在一起） */
export function groupLogs(days: LogDay[], logs: readonly ProjectLog[]): LogDay[] {
    const result = days.map(day => ({...day, users: day.users.map(user => ({...user, logs: [...user.logs]}))}))
    for (const log of logs) {
        const key = `${log.time.ymd} ${log.time.week}`
        let day = result.find(item => item.key === key)
        if (!day) {
            day = {key, ymd: log.ymd, users: []}
            result.push(day)
        }
        const user = day.users.find(item => item.userid === log.userid)
        if (user) {
            user.logs.push(log)
        } else {
            day.users.push({userid: log.userid, logs: [log]})
        }
    }
    return result
}

export type LogChange
    = | {type: 'tags', data: TaskTag[]}
        | {type: 'link', data: {title: string, url: string}}
        | {type: 'user', data: Array<number | string>}
        | {type: 'value', data: string}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

function toChange(item: unknown): LogChange | null {
    if (!isObject(item)) {
        return {type: 'value', data: item == null ? '' : String(item)}
    }
    switch (item['type']) {
        case 'tag':
            return {type: 'tags', data: [item as unknown as TaskTag]}
        case 'tags':
            return Array.isArray(item['data']) ? {type: 'tags', data: item['data'] as TaskTag[]} : null
        case 'link':
            return isObject(item['data']) ? {type: 'link', data: item['data'] as {title: string, url: string}} : null
        case 'user':
        case 'userid':
            return {type: 'user', data: ([] as Array<number | string>).concat(item['data'] as number | string)}
        case 'value':
            return {type: 'value', data: item['data'] == null ? '' : String(item['data'])}
        default:
            return null
    }
}

/** record 里的改动：标签 / 链接 / 人员 / 改前改后的值；没有则为 [] */
export function logChanges(record: ProjectLog['record']): LogChange[] {
    if (!isObject(record)) {
        return []
    }
    if (Array.isArray(record['tags'])) {
        return [{type: 'tags', data: record['tags'] as TaskTag[]}]
    }
    if (isObject(record['link'])) {
        return [{type: 'link', data: record['link'] as {title: string, url: string}}]
    }
    if (record['userid']) {
        return [{type: 'user', data: ([] as Array<number | string>).concat(record['userid'] as number | string)}]
    }
    const change = record['change']
    const list = Array.isArray(change) ? change : isObject(change) ? [change] : []
    return list.map(toChange).filter((item): item is LogChange => !!item)
}

/** 可以「重置」回去的工作流状态名（任务动态里的工作流变更） */
export function logResetFlow(record: ProjectLog['record']): string {
    if (!isObject(record) || !isObject(record['flow'])) {
        return ''
    }
    const name = String(record['flow']['flow_item_name'] ?? '')
    const parts = name.split('|')
    return (parts.length > 1 ? parts[1] : name) ?? ''
}

export function logSubtask(record: ProjectLog['record']): ProjectLogRecord['subtask'] | undefined {
    return isObject(record) && isObject(record['subtask']) ? record['subtask'] as ProjectLogRecord['subtask'] : undefined
}
