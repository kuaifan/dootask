/**
 * 客户端（Electron / App）用户设置的服务器地址，存 IndexedDB 的 cacheServerUrl（与旧版同一个键）
 * 网页版不会存，接口直接走当前站点
 */
import {idbGet} from '@/storage/idb'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** 接口根地址，以 /api/ 结尾 */
        cacheServerUrl: string
    }
}

/** 启动时恢复服务器地址，要在发出任何请求之前 */
export async function restoreServerUrl(): Promise<void> {
    const url = await idbGet('cacheServerUrl')
    if (url) {
        window.systemInfo.apiUrl = url
    }
}
