/**
 * 系统设置（system/setting）：全局只请求一次，并发调用共用同一个请求
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {isApp} from '@/platform/env'
import {updateServerTimezone} from './server-time'

/** 用到哪个字段再登记类型 */
export interface SystemSettings {
    /** 系统名称 */
    system_alias?: string
    login_logo?: string
    /** 端到端加密：open 开启 */
    e2e_message?: string
    server_timezone?: string
    server_version?: string
    /** 任务默认上下班时间 [开始, 结束]（'HH:mm'），选整天的计划时间时换成它 */
    task_default_time?: string[]
    /** 任务可见性一直显示在详情里：open 开启 */
    task_visible?: string
    /** 任务流转记录与指派：open 开启 */
    project_task_handoff?: string
    /** App 里隐藏 AI 功能（应用商店审核） */
    app_ai_hidden?: boolean
    /** 单个文件上传上限（MB） */
    file_upload_limit?: string | number
    [key: string]: unknown
}

/** 没设置上传上限时的默认值（KB） */
const DEFAULT_UPLOAD_LIMIT = 1024000

export const useSystemStore = defineStore('system', () => {
    const settings = ref<SystemSettings>({})
    let loading: Promise<SystemSettings> | null = null
    const loaded = ref(false)

    /** App 里隐藏 AI：设置还没取到时先隐藏，免得启动时闪现 */
    const appAiHidden = computed(() => isApp && (!loaded.value || settings.value.app_ai_hidden === true))

    /**
     * 取系统设置；已取过直接返回，force 时重新请求
     */
    function load(force = false): Promise<SystemSettings> {
        if (loaded.value && !force) {
            return Promise.resolve(settings.value)
        }
        loading ??= get<SystemSettings>('system/setting').then(({data}) => {
            settings.value = data
            loaded.value = true
            updateServerTimezone(data.server_timezone ?? '')
            return data
        }).finally(() => {
            loading = null
        })
        return loading
    }

    /** 单个文件上传上限（KB） */
    const uploadLimit = computed(() => {
        const limit = Number(settings.value.file_upload_limit)
        return limit > 0 ? limit * 1024 : DEFAULT_UPLOAD_LIMIT
    })

    return {settings, loaded, appAiHidden, uploadLimit, load}
})
