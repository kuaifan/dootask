/**
 * 系统功能开关（apps/functions，「系统功能」应用提供）：工作报告、日历、我的收藏、最近打开、签到打卡的入口统一以此判断
 * - 开关没取到（接口失败、应用未安装）时一律当作关闭
 * - 缓存到本地，启动时先用缓存显示入口；随微应用状态一起刷新（microapp/store.ts 的 refresh）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get} from '@/api/client'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSet} from '@/storage/idb'

export type SystemFunction = 'report' | 'calendar' | 'favorite' | 'recent' | 'checkin'

export type SystemFunctions = Partial<Record<SystemFunction, boolean>>

declare module '@/storage/idb' {
    interface IdbSchema {
        systemFunctions: SystemFunctions
    }
}

export const useFunctionsStore = defineStore('systemFunctions', () => {
    const functions = ref<SystemFunctions>({})

    function enabled(name: SystemFunction): boolean {
        return functions.value[name] === true
    }

    /** 明确关闭（开关已取到且为关闭；还没取到时不算） */
    function disabled(name: SystemFunction): boolean {
        return functions.value[name] === false
    }

    async function restore(): Promise<void> {
        functions.value = await idbGet('systemFunctions') ?? {}
    }

    async function load(): Promise<void> {
        const {data} = await get<{functions?: SystemFunctions}>('apps/functions', undefined, {checkNetwork: false})
        functions.value = data.functions ?? {}
        await idbSet('systemFunctions', functions.value)
    }

    return {functions, enabled, disabled, restore, load}
})

onCacheRead(() => useFunctionsStore().restore(), 'core')
