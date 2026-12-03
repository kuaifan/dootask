import {describe, expect, it} from 'vitest'
import {fileFullName, fileThumb, folderPath, keepAfterLoad, visibleFiles} from './list'
import type {FileItem} from './store'

const ME = 1

function file(id: number, patch: Partial<FileItem> = {}): FileItem {
    return {
        id, pid: 0, name: `f${id}`, type: 'document', ext: '', size: 0,
        userid: ME, created_id: ME, share: 0, permission: 1000, ...patch,
    }
}

const ids = (list: FileItem[]) => list.map(({id}) => id)

describe('visibleFiles', () => {
    const files = [
        file(1, {name: 'b'}),
        file(2, {name: 'a', type: 'folder'}),
        file(3, {name: 'c', share: 1}),
        file(4, {name: 'd', userid: 2, share: 1, permission: 0}),
        file(5, {name: 'e', pid: 2}),
    ]
    const base = {pid: 0, board: 'mine' as const, source: 'all' as const, keyword: '', userId: ME}

    it('我的文件根目录：我拥有的全部，文件夹在前', () => {
        expect(ids(visibleFiles(files, base))).toEqual([2, 1, 3])
    })

    it('共享文件根目录：我共享出去的 + 共享给我的，可按来源筛选', () => {
        expect(ids(visibleFiles(files, {...base, board: 'shared'}))).toEqual([3, 4])
        expect(ids(visibleFiles(files, {...base, board: 'shared', source: 'byme'}))).toEqual([3])
        expect(ids(visibleFiles(files, {...base, board: 'shared', source: 'tome'}))).toEqual([4])
    })

    it('子文件夹不分板块', () => {
        expect(ids(visibleFiles(files, {...base, pid: 2, board: 'shared'}))).toEqual([5])
    })

    it('搜索不限文件夹', () => {
        expect(ids(visibleFiles([file(1, {name: '周报'}), file(2, {name: '月报', pid: 9})], {...base, keyword: '报'}))).toEqual([1, 2])
    })
})

describe('folderPath', () => {
    it('从根到当前，遇到没有权限的上级停止', () => {
        const files = [
            file(1, {type: 'folder', permission: -1}),
            file(2, {type: 'folder', pid: 1}),
            file(3, {type: 'folder', pid: 2}),
        ]
        expect(ids(folderPath(files, 3))).toEqual([2, 3])
    })

    it('数据成环不死循环', () => {
        expect(ids(folderPath([file(1, {pid: 2}), file(2, {pid: 1})], 1))).toEqual([2, 1])
    })
})

describe('keepAfterLoad', () => {
    const range = {pid: 0, scope: 'mine' as const, ids: new Set([1]), userId: ME}

    it('结果里有的、其他文件夹的保留', () => {
        expect(keepAfterLoad(file(1), range)).toBe(true)
        expect(keepAfterLoad(file(9, {pid: 5}), range)).toBe(true)
    })

    it('子文件夹里结果没有的删掉', () => {
        expect(keepAfterLoad(file(9, {pid: 5}), {...range, pid: 5})).toBe(false)
    })

    it('根目录只清当前板块', () => {
        expect(keepAfterLoad(file(9), range)).toBe(false)
        expect(keepAfterLoad(file(9, {userid: 2}), range)).toBe(true)
        const shared = {...range, scope: 'shared' as const}
        expect(keepAfterLoad(file(9), shared)).toBe(true)
        expect(keepAfterLoad(file(9, {share: 1}), shared)).toBe(false)
        expect(keepAfterLoad(file(9, {userid: 2}), shared)).toBe(false)
    })
})

describe('fileFullName / fileThumb', () => {
    it('名称带扩展名', () => {
        expect(fileFullName({name: 'a', ext: 'png'})).toBe('a.png')
        expect(fileFullName({name: 'a', ext: ''})).toBe('a')
    })

    it('只有图片有缩略图，没有尺寸时用原图', () => {
        expect(fileThumb(file(1, {ext: 'pdf', image_url: 'x.pdf'}))).toBe('')
        expect(fileThumb(file(1, {type: 'picture', ext: 'png', image_url: 'https://cdn.test/a.png'}))).toBe('https://cdn.test/a.png')
    })
})
