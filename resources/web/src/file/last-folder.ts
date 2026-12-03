/**
 * 上次打开的文件夹（IndexedDB 的 fileFolderId，与旧版同一个键）和板块：从导航进文件页时回到这里
 */
import type {RouteLocationRaw} from 'vue-router'
import {idbGet} from '@/storage/idb'
import {fileBoard} from './preferences'

declare module '@/storage/idb' {
    interface IdbSchema {
        fileFolderId: number
    }
}

export async function fileHomeLocation(): Promise<RouteLocationRaw> {
    const board = fileBoard.value
    const folderId = board === 'collaboration' ? 0 : Number(await idbGet('fileFolderId')) || 0
    return {name: 'manage-file', params: folderId > 0 ? {folderId} : {}, query: {board}}
}
