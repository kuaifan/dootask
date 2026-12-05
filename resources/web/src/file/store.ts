/**
 * 文件缓存（文件页、面包屑、搜索共用）
 * - 存 IndexedDB 的 fileLists（与旧版同一个键），首屏先显示缓存
 * - 写入时与已有字段合并；删除时连同子项递归删掉
 * - file/lists 按文件夹和板块拉取，拉完只清掉本次范围内的过期项（见 list.ts keepAfterLoad）
 * - 推送 file：add / update 写入，delete 删除
 * - 写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get} from '@/api/client'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {onSocket} from '@/realtime/socket'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {useUserStore} from '@/user/store'
import {keepAfterLoad, type FileScope} from './list'

/** 用到哪个字段再登记类型 */
export interface FileItem {
    id: number
    pid: number
    name: string
    /** folder、document、mind、word、picture 等 */
    type: string
    ext: string
    size: number
    /** 所有者 */
    userid: number
    created_id: number
    /** 1 为已共享 */
    share: number
    /** -1 无权限、0 只读、1 读写、1000 所有者 */
    permission: number
    image_url?: string
    image_width?: number
    image_height?: number
    created_at?: string
    updated_at?: string
    [key: string]: unknown
}

declare module '@/storage/idb' {
    interface IdbSchema {
        fileLists: FileItem[]
    }
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        file: {action: 'add' | 'update', data: FileItem | FileItem[]}
            | {action: 'delete', data: {id: number}}
            /** 打包进度（见 pack.ts） */
            | {action: 'compress', data: {name: string, url: string, progress: number}}
            /** 有人或 AI 保存了内容（见 content/FileContent.vue）；time 为秒 */
            | {
                action: 'content'
                data: {
                    id: number
                    source?: 'user' | 'ai' | 'ai_rollback'
                    version_id?: number
                    prev_version_id?: number
                    restored_from_id?: number
                    summary?: string
                    operator_id?: number
                }
                nickname: string
                time: number
            }
    }
}

export const useFileStore = defineStore('file', () => {
    const files = ref<FileItem[]>([])

    function persist() {
        idbSaveLater('fileLists', files.value, 600)
    }

    const remote = windowSync('file', {
        put(list: FileItem[]) {
            putRecords(files, list)
            persist()
        },
        remove(ids: number[]) {
            removeRecords(files, ids)
            persist()
        },
    })

    function find(id: number): FileItem | undefined {
        return files.value.find(file => file.id === id)
    }

    function save(data: FileItem | FileItem[]) {
        const changed: FileItem[] = []
        for (const item of Array.isArray(data) ? data : [data]) {
            const id = Number(item.id)
            const next = {...find(id), ...item, id}
            putRecords(files, [next])
            changed.push(next)
        }
        persist()
        remote.put(changed)
    }

    /** 删掉文件和它下面的所有子项 */
    function forget(ids: number[]) {
        const removed = new Set(ids)
        let size = 0
        while (size !== removed.size) {
            size = removed.size
            for (const file of files.value) {
                if (removed.has(file.pid)) {
                    removed.add(file.id)
                }
            }
        }
        const rest = files.value.filter(file => !removed.has(file.id))
        if (rest.length !== files.value.length) {
            files.value = rest
            persist()
            remote.remove([...removed])
        }
    }

    /** 拉一个文件夹（根目录按板块） */
    async function load(pid: number, scope: FileScope): Promise<void> {
        const {data} = await get<FileItem[]>('file/lists', {pid, scope})
        const range = {pid, scope, ids: new Set(data.map(file => Number(file.id))), userId: useUserStore().userId}
        files.value = files.value.filter(file => keepAfterLoad(file, range))
        save(data)
    }

    /** 拉单个文件（直接打开文件地址、本地还没有时） */
    async function loadOne(id: number): Promise<FileItem> {
        const {data} = await get<FileItem>('file/one', {id})
        save(data)
        return find(id)!
    }

    /** 按名称搜索，结果写入缓存 */
    async function search(key: string): Promise<void> {
        const {data} = await get<FileItem[]>('file/search', {key})
        save(data)
    }

    async function restore(): Promise<void> {
        files.value = await idbGet('fileLists') ?? []
    }

    return {files, find, save, forget, load, loadOne, search, restore}
})

onCacheRead(() => useFileStore().restore())
onSocket('file', message => {
    const store = useFileStore()
    switch (message.action) {
        case 'add':
        case 'update':
            store.save(message.data)
            break
        case 'delete':
            store.forget([Number(message.data.id)])
            break
    }
})
