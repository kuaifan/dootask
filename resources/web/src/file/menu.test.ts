import {describe, expect, it} from 'vitest'
import type {DropdownOption} from '@/ui/dropdown'
import {cleanFileName} from './list'
import {deleteConfirmText, fileMenu, newFileMenu, newFileType, packName, selectionPack} from './menu'
import type {FileItem} from './store'

const ME = 1

function file(id: number, patch: Partial<FileItem> = {}): FileItem {
    return {
        id, pid: 0, name: `f${id}`, type: 'document', ext: '', size: 0,
        userid: ME, created_id: ME, share: 0, permission: 1000, ...patch,
    }
}

const context = {userId: ME, searching: false, selected: false, selectionCount: 0, favorited: false}

/** 菜单写成 命令 列表，分隔线写成 | */
function outline(items: DropdownOption[]): string[] {
    return items.flatMap(item => [...item.divided ? ['|'] : [], String(item.command ?? item.label)])
}

const pick = (items: DropdownOption[], command: string) => items.find(item => item.command === command)

describe('newFileMenu', () => {
    it('分组之间有分隔线，命令带类型', () => {
        expect(outline(newFileMenu())).toEqual([
            'new:folder', '|', 'new:upload', 'new:updir', '|', 'new:document', 'new:drawio', 'new:mind', '|', 'new:word', 'new:excel', 'new:ppt',
        ])
        expect(newFileType('new:mind')).toBe('mind')
        expect(newFileType('open')).toBeNull()
    })
})

describe('fileMenu', () => {
    it('自己的文件：共享、收藏、发送、链接、下载一组', () => {
        expect(outline(fileMenu(file(1, {ext: 'txt'}), context))).toEqual([
            'open', 'select', '|', '新建', '|', 'rename', 'copy', 'shear',
            '|', 'share', 'favorite', 'send', 'link', 'download', '|', 'delete',
        ])
    })

    it('别人的未共享文件：收藏、发送跟着剪切，链接、下载另起一组；搜索时有在上层文件夹中显示', () => {
        const menu = fileMenu(file(1, {userid: 2, created_id: 2}), {...context, searching: true, selectionCount: 2})
        expect(outline(menu)).toEqual([
            'open', 'upper', 'select', '|', '新建', '|', 'rename', 'copy', 'shear', 'favorite', 'send',
            '|', 'link', 'download', 'pack', '|', 'delete',
        ])
        expect(pick(menu, 'shear')?.disabled).toBe(true)
        expect(pick(menu, 'delete')?.disabled).toBe(true)
    })

    it('别人共享给我的：退出共享；只读时不能下载', () => {
        const menu = fileMenu(file(1, {userid: 2, share: 1, permission: 0, ext: 'txt'}), context)
        expect(pick(menu, 'leave')).toBeTruthy()
        expect(pick(menu, 'download')?.disabled).toBe(true)
        expect(pick(menu, 'delete')?.disabled).toBe(false)
    })

    it('文件夹不能复制、收藏、发送、链接', () => {
        const menu = fileMenu(file(1, {type: 'folder'}), context)
        expect(['copy', 'favorite', 'send', 'link'].map(command => pick(menu, command)?.disabled)).toEqual([true, true, true, true])
    })
})

describe('selectionPack', () => {
    it('多于 1 项或含文件夹时显示，含只读项时禁用', () => {
        expect(selectionPack([file(1)]).show).toBe(false)
        expect(selectionPack([file(1, {type: 'folder'})]).show).toBe(true)
        expect(selectionPack([file(1), file(2, {permission: 0})])).toEqual({show: true, disabled: true})
    })
})

describe('确认文案', () => {
    it('按数量和类型区分', () => {
        expect(deleteConfirmText([file(1, {name: 'a', type: 'folder'})])).toEqual({title: '删除文件夹', content: '你确定要删除【a】文件夹吗？'})
        expect(deleteConfirmText([file(1, {name: 'a'}), file(2, {type: 'folder'})]).content).toBe('你确定要删除【a】等2个文件吗？')
        expect(packName([file(1, {name: 'a', type: 'folder'}), file(2, {type: 'folder'})])).toBe('打包下载【a】等2个文件夹')
    })

    it('文件名去掉不能用的字符', () => {
        expect(cleanFileName('a/b\\c:d*e?"f"<g>|h')).toBe('abcdefgh')
    })
})
