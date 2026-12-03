/**
 * 看板的排序规则：列表按 sort、id；列表里未完成的按 sort、id 在前，已完成的按完成时间在后
 * 拖动后按界面顺序生成 project/sort 的参数，以及本地要更新的列表 / 任务排序（子任务跟着主任务走）
 */
import {dayjs} from '@/utils/dayjs'
import type {Task, TaskPatch} from '@/task/types'
import type {ProjectColumn} from '../columns'

export function sortColumns(columns: ProjectColumn[]): ProjectColumn[] {
    return [...columns].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id)
}

const completeTime = (task: Task) => task.complete_at ? dayjs(task.complete_at).valueOf() : 0

export function compareColumnTasks(a: Task, b: Task): number {
    if (a.complete_at || b.complete_at) {
        return completeTime(a) - completeTime(b)
    }
    return (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id
}

/** project/sort 的 sort 参数：每个列表的任务 ID（界面顺序） */
export interface ColumnOrder {
    id: number
    task: number[]
}

/** 只排列表时，各列表的新 sort */
export function columnSortPatches(order: ColumnOrder[]): Array<Pick<ProjectColumn, 'id' | 'sort'>> {
    return order.map(({id}, index) => ({id, sort: index}))
}

/** 排任务时，各任务（含其子任务）的新 sort 和 column_id */
export function taskSortPatches(order: ColumnOrder[], tasks: Task[]): TaskPatch[] {
    const patches: TaskPatch[] = []
    for (const column of order) {
        column.task.forEach((id, sort) => {
            patches.push({id, sort, column_id: column.id})
            tasks.filter(task => task.parent_id === id).forEach(sub => patches.push({id: sub.id, sort, column_id: column.id}))
        })
    }
    return patches
}

/** 两次顺序是否相同 */
export function sameOrder(a: ColumnOrder[], b: ColumnOrder[]): boolean {
    return JSON.stringify(a) === JSON.stringify(b)
}

/** 描述（HTML）转成一行纯文本 */
export function htmlText(html: string): string {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/* eslint-disable local/no-hardcoded-color -- 列表颜色是业务数据（存在列表上），与主题无关 */
/** 列表颜色（同旧版 columnColorList），名称显示时翻译 */
export const COLUMN_COLORS: ReadonlyArray<{name: string, color: string}> = [
    {name: '默认', color: ''},
    {name: '蓝色', color: '#51abea'},
    {name: '绿色', color: '#73b45c'},
    {name: '黄色', color: '#f2d86d'},
    {name: '橙色', color: '#faaa6c'},
    {name: '红色', color: '#ff7070'},
    {name: '紫色', color: '#b583e3'},
    {name: '粉色', color: '#ff819c'},
    {name: '青色', color: '#3ad1c8'},
    {name: '棕色', color: '#947364'},
    {name: '灰色', color: '#999999'},
    {name: '深蓝', color: '#2b5caa'},
    {name: '深绿', color: '#1a7f5a'},
    {name: '金色', color: '#ffd700'},
    {name: '湖蓝', color: '#00bcd4'},
]
/* eslint-enable local/no-hardcoded-color */

/** 列表菜单：修改名称、归档已完成、删除、改颜色（color:#xxxxxx，空为默认） */
export type ColumnCommand = 'title' | 'archive' | 'remove' | `color:${string}`
