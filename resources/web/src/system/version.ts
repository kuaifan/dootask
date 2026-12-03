/**
 * 新版本状态：服务端新版本（管理员检查）、客户端新版本与下载地址（app/version-check.ts 写入）
 * 用户菜单据此显示红点和「更新系统」「更新客户端」「客户端下载」
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get} from '@/api/client'

export const useVersionStore = defineStore('version', () => {
    /** 服务端可升级到的版本，没有新版为空 */
    const systemNewVersion = ref('')
    /** 已下载好的客户端新版本（Electron） */
    const clientNewVersion = ref('')
    /** 客户端新版本的更新说明 */
    const clientUpdateNote = ref('')
    /** 客户端下载地址（只在浏览器里取） */
    const clientDownloadUrl = ref('')

    /** 检查服务端新版本，只有管理员能查；服务端缓存 10 分钟 */
    async function checkSystemUpdate(): Promise<void> {
        try {
            const {data} = await get<{has_update?: boolean, latest_version?: string}>('system/update/check', undefined, {checkNetwork: false})
            systemNewVersion.value = data.has_update ? String(data.latest_version ?? '') : ''
        } catch {
            // 检查失败不提示
        }
    }

    return {systemNewVersion, clientNewVersion, clientUpdateNote, clientDownloadUrl, checkSystemUpdate}
})
