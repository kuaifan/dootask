/**
 * 文件操作（调接口、写缓存、确认框），文件页的菜单、操作条共用
 * - 失败统一弹错误框；需要确认的操作返回是否已完成
 */
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {downloadUrl} from '@/app/open'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {formatSize} from '@/utils/size'
import {fileFullName} from './list'
import {deleteConfirmText, packConfirmText, packName} from './menu'
import {usePackStore} from './pack'
import {useFileStore, type FileItem} from './store'

export interface FileNameDraft {
    /** 0 为新建 */
    id: number
    pid: number
    name: string
    type: string
}

/** 新建或重命名（同一个接口），返回保存后的文件；失败时弹错误并返回 null */
export async function saveFileName({id, pid, name, type}: FileNameDraft): Promise<FileItem | null> {
    try {
        const {data, msg} = await post<FileItem>('file/add', {id, pid, name, type})
        toast.success(msg)
        useFileStore().save(data)
        return data
    } catch (error) {
        alertApiError(error)
        return null
    }
}

export async function copyFile(file: FileItem): Promise<void> {
    try {
        const {data, msg} = await post<FileItem>('file/copy', {id: file.id})
        toast.success(msg)
        useFileStore().save(data)
    } catch (error) {
        alertApiError(error)
    }
}

/**
 * 移动到文件夹，返回是否成功
 * 目标在共享文件夹里时，正在共享的文件不能移进去（共享不能嵌套）
 */
export async function moveFiles(ids: number[], pid: number, intoShared: boolean): Promise<boolean> {
    const store = useFileStore()
    if (intoShared) {
        const shared = ids.map(id => store.find(id)).find(file => file?.share)
        if (shared) {
            void dialog.error($L('(*) 当前正在共享，无法移动到另一个共享文件夹内', shared.name))
            return false
        }
    }
    try {
        const {data, msg} = await post<FileItem[]>('file/move', {ids, pid})
        toast.success(msg)
        store.save(data)
        return true
    } catch (error) {
        alertApiError(error)
        return false
    }
}

/** 确认后删除（连同子项从缓存去掉），返回是否已删除 */
export function confirmRemove(files: FileItem[]): Promise<boolean> {
    const {title, content} = deleteConfirmText(files)
    const ids = files.map(({id}) => id)
    return dialog.confirm({
        title,
        content,
        okType: 'danger',
        onOk: async () => {
            const {msg} = await post('file/remove', {ids})
            useFileStore().forget(ids)
            return msg
        },
    })
}

export function confirmDownload(file: FileItem): void {
    if (!file.ext) {
        return
    }
    void dialog.confirm({
        title: $L('下载文件'),
        content: `${fileFullName(file)} (${formatSize(file.size)})`,
        okText: $L('立即下载'),
        onOk: () => downloadUrl(apiUrl(`file/content?id=${file.id}&down=yes`)),
    })
}

/** 确认后打包下载，加入打包列表；同时只能有一个在打包 */
export function confirmPack(files: FileItem[]): void {
    if (files.length === 0) {
        return
    }
    const {title, content} = packConfirmText(files)
    void dialog.confirm({
        title,
        content,
        onOk: () => {
            const pack = usePackStore()
            if (pack.packing) {
                toast.warning($L('请等待打包完成'))
                return
            }
            post<{name: string, url: string}>('file/download/pack', {ids: files.map(({id}) => id), name: packName(files)})
                .then(({data}) => pack.add(data))
                .catch(alertApiError)
        },
    })
}

/** 确认后退出别人共享给我的文件（从缓存去掉） */
export function confirmLeaveShare(file: FileItem): void {
    void dialog.confirm({
        content: $L('你确定要退出【(*)】共享成员吗？', file.name),
        okType: 'danger',
        onOk: async () => {
            const {msg} = await post('file/share/out', {id: file.id})
            useFileStore().forget([file.id])
            return msg
        },
    })
}

export interface SendTargets {
    userids: number[]
    dialogids: number[]
}

/** 把文件发到会话，返回提示语（失败抛出） */
export async function sendFile(fileId: number, targets: SendTargets, leaveMessage: string): Promise<string> {
    const {data, msg} = await post<{msgs?: DialogMessage[]}>('dialog/msg/sendfileid', {
        ...targets,
        leave_message: leaveMessage,
        file_id: fileId,
    })
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    const dialogs = useDialogStore()
    sent.forEach(message => dialogs.updateLastMsg(message))
    return msg
}
