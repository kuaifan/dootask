/**
 * 设置页用的服务器信息（system/version）：服务器版本、登录设备数
 * - 进入设置页时刷新：第一次立即请求，之后 1 秒防抖
 * - 登录设备页拉到列表后直接改设备数
 */
import {reactive} from 'vue'
import {get} from '@/api/client'

export const serverInfo = reactive({
    /** 取不到时为空 */
    version: '',
    deviceCount: 0,
})

let timer: ReturnType<typeof setTimeout> | undefined
let requested = false

export function refreshServerInfo(): void {
    clearTimeout(timer)
    timer = setTimeout(async () => {
        try {
            const {data} = await get<{version?: string, device_count?: number}>('system/version', undefined, {checkNetwork: false})
            serverInfo.version = String(data.version ?? '')
            serverInfo.deviceCount = Number(data.device_count) || 0
        } catch {
            // 取不到时版本信息显示「获取失败」
        }
    }, requested ? 1000 : 0)
    requested = true
}
