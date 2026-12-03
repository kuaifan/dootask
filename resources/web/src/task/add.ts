/**
 * 新建任务的辅助：上次用的项目 / 列表（存 IndexedDB），默认放到哪个项目 / 列表，任务模板标签怎么排，App 原生新建任务页的预设
 * - App 原生新建任务页另记最近用过的几个项目 / 列表（选择器的「最近」）
 */
import {useColumnStore, type ProjectColumn} from '@/project/columns'
import {sortProjects, writableProjects} from '@/project/list'
import {useProjectStore, type Project} from '@/project/store'
import type {TaskTemplate} from '@/project/templates'
import {idbGet, idbSet} from '@/storage/idb'
import {dayjs} from '@/utils/dayjs'
import type {TaskAddPreset} from './types'

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheAddTaskProjectId: number
        cacheAddTaskColumnId: number
        cacheAddTaskRecentPlaces: AddPlace[]
    }
}

export interface AddPlace {
    projectId: number
    columnId: number
}

/** 「最近」里记几个 */
const RECENT_PLACES = 3

/** 本项目没有模板时，从别的项目借用的模板显示几个 */
export const BORROWED_TEMPLATES = 3

export async function lastAddTarget(): Promise<{projectId: number, columnId: number}> {
    const [projectId, columnId] = await Promise.all([idbGet('cacheAddTaskProjectId'), idbGet('cacheAddTaskColumnId')])
    return {projectId: projectId ?? 0, columnId: columnId ?? 0}
}

export function saveAddTarget(projectId: number, columnId: number): void {
    void idbSet('cacheAddTaskProjectId', projectId)
    void idbSet('cacheAddTaskColumnId', columnId)
}

export async function recentAddPlaces(): Promise<AddPlace[]> {
    const list = await idbGet('cacheAddTaskRecentPlaces') ?? []
    return list.filter(item => item.projectId > 0 && item.columnId > 0).slice(0, RECENT_PLACES)
}

/** 记下这次新建用的项目与列表：排到最前、去重，同时作为下次的默认 */
export async function rememberAddPlace(projectId: number, columnId: number): Promise<void> {
    saveAddTarget(projectId, columnId)
    const list = (await recentAddPlaces()).filter(item => item.columnId !== columnId)
    await idbSet('cacheAddTaskRecentPlaces', [{projectId, columnId}, ...list].slice(0, RECENT_PLACES))
}

/**
 * 新建任务默认放的项目和列表：项目按 给定的 → 当前打开的 → 上次用的 → 第一个，列表按 给定的 → 上次用的 → 第一个（没缓存列表时现取）
 * 没有可写的项目或项目没有列表时为 null
 */
export async function resolveAddTarget(presetProject: number, presetColumn: number, currentProject: number): Promise<{project: Project, column: ProjectColumn} | null> {
    const last = await lastAddTarget()
    const projects = sortProjects(writableProjects(useProjectStore().projects))
    const project = [presetProject, currentProject, last.projectId].map(id => id && projects.find(item => item.id === id)).find(item => !!item) || projects[0]
    if (!project) {
        return null
    }
    const columnStore = useColumnStore()
    if (columnStore.ofProject(project.id).length === 0) {
        await columnStore.load(project.id).catch(error => console.warn('[task]', error))
    }
    const columns = columnStore.ofProject(project.id)
    const column = [presetColumn, last.columnId].map(id => id && columns.find(item => item.id === id)).find(item => !!item) || columns[0]
    return column ? {project, column} : null
}

const bySort = (a: TaskTemplate, b: TaskTemplate) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id

/**
 * 模板标签：本项目有模板时显示本项目的全部（按排序），否则显示别的项目最常用的几个；
 * more 为还有没显示的模板（显示「更多...」打开搜索）。项目关闭了模板共享（share=false）时只用本项目的
 */
export function templateChips(templates: readonly TaskTemplate[], projectId: number, share: boolean): {list: TaskTemplate[], more: boolean} {
    const own = templates.filter(item => item.project_id === projectId).sort(bySort)
    if (!share) {
        return {list: own, more: false}
    }
    const others = templates.filter(item => item.project_id !== projectId)
    if (own.length > 0) {
        return {list: own, more: others.length > 0}
    }
    const list = [...others].sort((a, b) => (Number(b.use_count) || 0) - (Number(a.use_count) || 0)).slice(0, BORROWED_TEMPLATES)
    return {list, more: others.length > BORROWED_TEMPLATES}
}

/** App 原生新建任务页的预设（bridge.md taskAdd）：时间为毫秒时间戳，开始、结束都有才带；选了优先级才带；描述为 HTML */
export function nativeTaskAddPreset(preset: TaskAddPreset): string {
    const [start = 0, end = 0] = (preset.times ?? []).map(time => time ? dayjs(time).valueOf() : 0)
    const timed = start > 0 && end > 0
    return JSON.stringify({
        name: preset.name || undefined,
        content: preset.content || undefined,
        projectId: preset.project_id || undefined,
        columnId: preset.column_id || undefined,
        start: timed ? start : undefined,
        end: timed ? end : undefined,
        priority: preset.p_name ? preset.p_level : undefined,
    })
}
