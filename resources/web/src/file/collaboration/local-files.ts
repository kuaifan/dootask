/**
 * 协作文件的下载按钮
 * - Electron：按下载管理器记录显示本地状态（未下载 / 下载中 / 已下载），已下载时点击"在文件夹中显示"，找不到文件就改回未下载；
 *   其余情况直接下载，过一会儿再问状态。下载管理器有变化时重新问；一次最多问 500 条，多的分批
 * - 其他端：确认"下载文件"后下载
 */
import {onScopeDispose, ref} from 'vue'
import {downloadUrl} from '@/app/open'
import {$L} from '@/i18n'
import {electronInvoke, electronListen} from '@/platform/electron'
import {isElectron} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {formatSize} from '@/utils/size'
import {collabDownloadPath, collabKey, collabName, type CollabFile} from './collaboration'

export type LocalStatus = 'missing' | 'downloading' | 'available'

/** 下载管理器一次最多查的条数 */
const BATCH_SIZE = 500
/** 发起下载后等下载管理器登记好再问状态 */
const REFRESH_DELAY = 500

function reference(item: CollabFile) {
    return {key: collabKey(item), msgId: item.msg_id, attachmentId: item.attachment_id}
}

/** items 为当前列表（下载管理器有变化时整体重新问） */
export function useLocalFiles(items: () => CollabFile[]) {
    const statuses = ref<Record<string, LocalStatus>>({})
    const timers = new Set<ReturnType<typeof setTimeout>>()

    async function refresh(list: CollabFile[] = items()) {
        if (!isElectron || list.length === 0) {
            return
        }
        const batches: ReturnType<typeof reference>[][] = []
        for (let index = 0; index < list.length; index += BATCH_SIZE) {
            batches.push(list.slice(index, index + BATCH_SIZE).map(reference))
        }
        try {
            const results = await Promise.all(batches.map(files => electronInvoke<Record<string, LocalStatus>>('downloadManager', {action: 'fileStatuses', files})))
            statuses.value = Object.assign({}, statuses.value, ...results)
        } catch {
            // 读不到下载记录时保留下载按钮
        }
    }

    function status(item: CollabFile): LocalStatus {
        return statuses.value[collabKey(item)] ?? 'missing'
    }

    function startDownload(item: CollabFile) {
        downloadUrl(apiUrl(collabDownloadPath(item)))
    }

    async function trigger(item: CollabFile) {
        if (!isElectron) {
            void dialog.confirm({
                title: $L('下载文件'),
                content: `${collabName(item)} (${formatSize(item.size)})`,
                okText: $L('立即下载'),
                onOk: () => startDownload(item),
            })
            return
        }
        const key = collabKey(item)
        switch (status(item)) {
            case 'downloading':
                return
            case 'available': {
                const shown = await electronInvoke<boolean>('downloadManager', {action: 'showFile', file: reference(item)}).catch(() => false)
                if (!shown) {
                    statuses.value = {...statuses.value, [key]: 'missing'}
                }
                return
            }
        }
        statuses.value = {...statuses.value, [key]: 'downloading'}
        startDownload(item)
        const timer = setTimeout(() => {
            timers.delete(timer)
            void refresh([item])
        }, REFRESH_DELAY)
        timers.add(timer)
    }

    function reset() {
        statuses.value = {}
    }

    if (isElectron) {
        onScopeDispose(electronListen('downloadItemsChanged', () => void refresh()))
    }
    onScopeDispose(() => timers.forEach(clearTimeout))

    return {status, refresh, trigger, reset}
}
