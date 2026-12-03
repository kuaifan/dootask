/**
 * 文件页的偏好（IndexedDB，与旧版同样的键）：上次的板块（地址没带板块时用）、网格 / 表格视图、表格排序、协作文件的视图
 * 各板块最后所在的文件夹只记在内存里，切回板块时回到那里
 */
import {reactive, ref, watch} from 'vue'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSaveLater} from '@/storage/idb'
import type {TableSort} from '@/ui/table'
import {isFileBoard, type FileBoard, type FileScope} from './list'

export type FileViewMode = 'block' | 'table'

declare module '@/storage/idb' {
    interface IdbSchema {
        fileBoard: FileBoard
        fileTableMode: FileViewMode
        /** 没有排序时存空对象 */
        cacheFileSort: Partial<TableSort>
        /** 协作文件的视图：宫格 / 列表 */
        collaborationFileViewMode: 'grid' | 'list'
    }
}

export const fileBoard = ref<FileBoard>('mine')
export const fileViewMode = ref<FileViewMode>('block')
export const fileSort = ref<TableSort | null>(null)
/** 协作文件的视图（默认列表） */
export const collabViewMode = ref<FileViewMode>('table')

/** 我的文件、共享文件板块最后所在的文件夹（协作文件没有文件夹） */
export const boardFolders = reactive<Record<FileScope, number>>({mine: 0, shared: 0})

let restored = false

onCacheRead(async () => {
    const [board, mode, sort, collabMode] = await Promise.all([
        idbGet('fileBoard'),
        idbGet('fileTableMode'),
        idbGet('cacheFileSort'),
        idbGet('collaborationFileViewMode'),
    ])
    fileBoard.value = isFileBoard(board) ? board : 'mine'
    fileViewMode.value = mode === 'table' ? 'table' : 'block'
    collabViewMode.value = collabMode === 'grid' ? 'block' : 'table'
    const {key, order} = sort ?? {}
    fileSort.value = key && order ? {key, order} : null
    Object.assign(boardFolders, {mine: 0, shared: 0})
    restored = true
})

watch(fileBoard, value => restored && idbSaveLater('fileBoard', value))
watch(fileViewMode, value => restored && idbSaveLater('fileTableMode', value))
watch(fileSort, value => restored && idbSaveLater('cacheFileSort', value ?? {}))
watch(collabViewMode, value => restored && idbSaveLater('collaborationFileViewMode', value === 'block' ? 'grid' : 'list'))
