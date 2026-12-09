/**
 * 项目面板提供给版面（看板、表格、甘特）的上下文：当前项目、身份、搜索和筛选后的任务
 */
import type {ComputedRef, InjectionKey, Ref} from 'vue'
import type {Task} from '@/task/types'
import {matchesCustomFieldsSearch} from '../fields/format'
import type {ProjectField} from '../fields/types'
import type {FlowFilter} from '../flow-filter'
import type {ProjectParameter} from '../parameters'
import type {ProjectRole} from '../panel-menu'
import type {Project} from '../store'
import type {LazyRender} from './lazy-render'

export interface ProjectPanelContext {
    project: ComputedRef<Project>
    role: ComputedRef<ProjectRole>
    /** 负责人视角只读 */
    readonly: ComputedRef<boolean>
    parameter: ComputedRef<ProjectParameter>
    /** 项目的全部任务（不含归档） */
    tasks: ComputedRef<Task[]>
    search: Ref<string>
    filter: Ref<FlowFilter>
    /** 任务是否符合工作流筛选和搜索 */
    matches: (task: Task) => boolean
    /** 任务是否被隐藏（不显示已完成、筛选、搜索） */
    taskHidden: (task: Task) => boolean
}

export const PROJECT_PANEL: InjectionKey<ProjectPanelContext> = Symbol('projectPanel')

/** 表格版面的按需渲染（各分组、各层任务行共用一个） */
export const TABLE_LAZY: InjectionKey<LazyRender> = Symbol('tableLazy')

/** 搜索：ID 完全相同，或名称、描述、自定义字段包含关键词（不区分大小写） */
export function matchesSearch(task: Task, keyword: string, fields: ProjectField[] = []): boolean {
    const text = keyword.trim()
    if (!text) {
        return true
    }
    return String(task.id) === text
        || `${task.name} ${task.desc ?? ''}`.toLowerCase().includes(text.toLowerCase())
        || matchesCustomFieldsSearch(task, fields, text)
}
