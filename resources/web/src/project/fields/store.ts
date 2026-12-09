/**
 * 项目任务自定义字段 Store
 * - 按项目 ID 缓存有效字段（全局启用 + 项目专属）
 * - 全局字段增删改后清空所有项目缓存，切换或刷新时自动重拉
 */
import {defineStore} from 'pinia'
import {reactive} from 'vue'
import {useTaskStore} from '@/task/store'
import {fetchProjectFields, saveTaskFieldValues} from './api'
import type {ProjectField} from './types'

export const useProjectFieldStore = defineStore('projectField', () => {
    const byProject = reactive<Record<number, ProjectField[]>>({})
    const loading = new Map<number, Promise<ProjectField[]>>()

    function fieldsOf(projectId: number): ProjectField[] {
        return byProject[projectId] ?? []
    }

    function cardFields(projectId: number): ProjectField[] {
        return fieldsOf(projectId).filter(field => field.enabled && field.show_in_card)
    }

    function tableFields(projectId: number): ProjectField[] {
        return fieldsOf(projectId).filter(field => field.enabled && field.show_in_table)
    }

    async function load(projectId: number, force = false): Promise<ProjectField[]> {
        if (projectId <= 0) {
            return []
        }
        if (!force && byProject[projectId]) {
            return byProject[projectId]!
        }
        const pending = loading.get(projectId)
        if (!force && pending) {
            return pending
        }
        const task = fetchProjectFields(projectId, false)
            .then(list => {
                byProject[projectId] = list
                return list
            })
            .finally(() => {
                if (loading.get(projectId) === task) {
                    loading.delete(projectId)
                }
            })
        loading.set(projectId, task)
        return task
    }

    /** 刷新指定项目缓存；不传则清空全部项目缓存（全局字段变更后调用） */
    function invalidate(projectId?: number): void {
        if (projectId === undefined) {
            for (const key of Object.keys(byProject)) {
                delete byProject[Number(key)]
            }
            return
        }
        delete byProject[projectId]
    }

    /** 更新单条任务的自定义字段值并同步本地 taskStore */
    async function updateTaskFields(taskId: number, values: Record<number | string, unknown>) {
        const result = await saveTaskFieldValues(taskId, values)
        useTaskStore().save({
            id: taskId,
            custom_fields: result.data.custom_fields,
        })
        return result
    }

    return {
        byProject,
        fieldsOf,
        cardFields,
        tableFields,
        load,
        invalidate,
        updateTaskFields,
    }
})
