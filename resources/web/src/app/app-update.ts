/**
 * App 新版本检查：壳只查询商店，提示由网页弹
 * - 新版本不能高于服务器版本（包内网页会调新接口，服务器没升级时先不提示）
 * - 自动检查：启动 3 秒后一次，之后每天第一次回到前台时一次；结果不对时静默
 * - 手动检查（设置页）：每种结果都提示
 */
import {get} from '@/api/client'
import {$L} from '@/i18n'
import {appModule, type AppUpdateResult} from '@/platform/app'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {compareVersion} from '@/utils/version'
import {openExternal} from './open'

function queryStore(): Promise<AppUpdateResult> {
    return new Promise(resolve => {
        const eeui = appModule('eeui')
        if (!eeui) {
            resolve({status: 'error'})
            return
        }
        eeui.checkUpdate(resolve)
    })
}

async function serverVersion(): Promise<string> {
    try {
        const {data} = await get<{version?: string}>('system/version', undefined, {checkNetwork: false})
        return String(data.version ?? '')
    } catch {
        return ''
    }
}

export async function checkAppUpdate(manual = false): Promise<void> {
    const {status, version = '', url = ''} = await queryStore()
    if (status !== 'update') {
        if (manual) {
            if (status === 'latest') {
                toast.success($L('已是最新版本'))
            } else {
                toast.error($L('检查更新失败，请稍后再试'))
            }
        }
        return
    }
    const server = await serverVersion()
    if (!server) {
        if (manual) {
            toast.error($L('检查更新失败，请稍后再试'))
        }
        return
    }
    if (compareVersion(version, server) > 0) {
        if (manual) {
            toast.warning($L('当前服务器版本较低，请等待服务器升级后再更新'))
        }
        return
    }
    await dialog.confirm({
        title: $L('发现新版本'),
        content: $L('DooTask 新版本 (*) 已发布，建议更新以获得更好的使用体验。', version),
        cancelText: $L('以后再说'),
        okText: $L('立即更新'),
        onOk: () => openExternal(url),
    })
}
