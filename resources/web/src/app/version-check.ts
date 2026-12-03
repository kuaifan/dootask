/**
 * 版本与资源（App.vue 里调一次），没有服务器地址时都不做
 * - 每 10 分钟请求 system/version：服务端接口版本低于 0.19.0 时警告（只警告一次）
 * - Electron 主窗口：把服务端版本发给主进程检查并下载客户端更新（客户端不会升到比服务端新）；
 *   下载好后弹更新窗口，更新说明里带「[版本号-Silence]」的不弹，只在用户菜单出现「更新客户端」
 * - 浏览器：算出客户端下载地址（generic 取 url/latest；github 查 releases 找同版本，结果缓存 10 分钟）
 * - 资源预取：启动时请求 system/prefetch，逐个 <link rel=prefetch>；Electron 子窗口不预取
 * - 命令 client.update 打开更新窗口，client.download 打开下载地址
 */
import {onScopeDispose, ref} from 'vue'
import {useIntervalFn} from '@vueuse/core'
import {get} from '@/api/client'
import {$L} from '@/i18n'
import {electronListen, electronSend} from '@/platform/electron'
import {env, isClient, isElectron} from '@/platform/env'
import {apiUrl, hasServer} from '@/platform/url'
import {registerCommand} from '@/shell/commands'
import {idbGet, idbSet} from '@/storage/idb'
import {useVersionStore} from '@/system/version'
import {dialog} from '@/ui/dialog'
import {compareVersion} from '@/utils/version'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** github 发布页地址的缓存（按服务端版本） */
        clientDownloadCache: {version: string, time: number, url: string}
    }
}

interface Publish {
    provider?: string
    url?: string
    owner?: string
    repo?: string
}

interface VersionInfo {
    version?: string
    /** 没有配置时是空数组 */
    publish?: Publish | []
}

const CHECK_INTERVAL = 600_000
const MIN_API_VERSION = '0.19.0'
const GITHUB_CACHE_TIME = 600_000

/** 客户端更新窗口是否打开 */
export const clientUpdateOpen = ref(false)

let warned = false
let githubLoading = false

async function githubDownloadUrl(owner: string, repo: string, version: string): Promise<string | null> {
    const cache = await idbGet('clientDownloadCache')
    if (cache?.version === version && Date.now() - cache.time < GITHUB_CACHE_TIME) {
        return cache.url
    }
    if (githubLoading) {
        return null
    }
    githubLoading = true
    try {
        const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases`)
        if (!response.ok) {
            return null
        }
        const releases = await response.json() as {tag_name?: string, html_url?: string}[]
        const url = Array.isArray(releases) ? releases.find(item => compareVersion(item.tag_name ?? '', version) === 0)?.html_url ?? '' : ''
        await idbSet('clientDownloadCache', {version, time: Date.now(), url})
        return url
    } finally {
        githubLoading = false
    }
}

/** 下载地址；这次取不到（请求中、失败）返回 null，保留原来的 */
async function downloadUrl(publish: Publish, version: string): Promise<string | null> {
    if (publish.provider === 'generic' && publish.url) {
        return `${publish.url}/latest`
    }
    if (publish.provider === 'github' && publish.owner && publish.repo) {
        return githubDownloadUrl(publish.owner, publish.repo, version)
    }
    return ''
}

async function checkVersion(): Promise<void> {
    if (!hasServer()) {
        return
    }
    const {data} = await get<VersionInfo>('system/version', undefined, {checkNetwork: false})
    const version = String(data.version ?? '')
    if (!warned && compareVersion(version, MIN_API_VERSION) < 0) {
        warned = true
        void dialog.warning($L('服务器（(*)）接口版本过低，部分功能可能无法正常使用。', new URL(apiUrl('../')).host))
    }
    if (isElectron) {
        if (!env.isSubWindow) {
            electronSend('updateCheckAndDownload', {apiVersion: version})
        }
        return
    }
    const publish = data.publish
    if (!isClient && publish && !Array.isArray(publish)) {
        const url = await downloadUrl(publish, version)
        if (url !== null) {
            useVersionStore().clientDownloadUrl = url
        }
    }
}

async function prefetchResources(): Promise<void> {
    if (!hasServer() || env.isSubWindow) {
        return
    }
    // 返回的是地址数组，不是 ret/msg/data 格式
    const response = await fetch(apiUrl('system/prefetch'))
    const list: unknown = await response.json()
    if (!Array.isArray(list)) {
        return
    }
    for (const url of list) {
        const link = document.createElement('link')
        link.rel = 'prefetch'
        link.href = String(url)
        link.onload = link.onerror = () => link.remove()
        document.head.append(link)
    }
}

export function useVersionCheck(): void {
    const version = useVersionStore()
    const check = () => checkVersion().catch(error => console.warn('[version]', error))

    void check()
    useIntervalFn(check, CHECK_INTERVAL)
    prefetchResources().catch(() => {})

    const offDownloaded = electronListen<{version: string, releaseNotes?: string}>('updateDownloaded', info => {
        const note = info.releaseNotes || $L('没有更新描述。')
        version.clientNewVersion = info.version
        version.clientUpdateNote = note
        if (!note.includes(`[${info.version}-Silence]`)) {
            clientUpdateOpen.value = true
        }
    })
    const offUpdate = registerCommand('client.update', () => {
        if (!version.clientNewVersion) {
            return false
        }
        clientUpdateOpen.value = true
    })
    const offDownload = registerCommand('client.download', () => {
        if (!version.clientDownloadUrl) {
            return false
        }
        window.open(version.clientDownloadUrl, '_blank')
    })

    onScopeDispose(() => {
        offDownloaded()
        offUpdate()
        offDownload()
    })
}
