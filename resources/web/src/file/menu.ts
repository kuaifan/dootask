/**
 * 文件页的菜单与确认文案（纯函数）：新建菜单、文件右键菜单、多选操作条的可用状态、删除 / 打包下载的确认文字
 * - 菜单项 command：新建为 new:类型，其余见 FileCommand
 */
import {$L} from '@/i18n'
import {joinMenuGroups, type DropdownOption} from '@/ui/dropdown'
import type {FileItem} from './store'

/** 新建菜单里的类型：upload、updir 为上传文件、上传文件夹，其余新建对应类型的文件 */
export type NewFileType = 'folder' | 'upload' | 'updir' | 'document' | 'drawio' | 'mind' | 'word' | 'excel' | 'ppt'

export type FileCommand = 'open' | 'upper' | 'select' | 'rename' | 'copy' | 'shear' | 'share' | 'leave'
    | 'favorite' | 'send' | 'link' | 'download' | 'pack' | 'delete'

const NEW_GROUPS: [NewFileType, string][][] = [
    [['folder', '新建文件夹']],
    [['upload', '上传文件'], ['updir', '上传文件夹']],
    [['document', '文本'], ['drawio', '图表'], ['mind', '思维导图']],
    [['word', 'Word 文档'], ['excel', 'Excel 工作表'], ['ppt', 'PPT 演示文稿']],
]

const NEW_PREFIX = 'new:'

/** 新建菜单（每项的图标由使用方按 newFileType 画类型图标） */
export function newFileMenu(): DropdownOption[] {
    return joinMenuGroups(NEW_GROUPS.map(group => group.map(([type, label]) => ({label: $L(label), command: NEW_PREFIX + type}))))
}

/** 新建菜单项的类型，不是新建项为 null */
export function newFileType(command: unknown): NewFileType | null {
    return typeof command === 'string' && command.startsWith(NEW_PREFIX) ? command.slice(NEW_PREFIX.length) as NewFileType : null
}

export interface FileMenuContext {
    userId: number
    /** 正在搜索（出现「在上层文件夹中显示」） */
    searching: boolean
    selected: boolean
    /** 当前选中了几项（多于 1 项出现「打包下载」） */
    selectionCount: number
    favorited: boolean
}

/** 不是所有者、又只有只读权限：不能下载 */
function readonly(file: FileItem, userId: number): boolean {
    return file.userid !== userId && file.permission === 0
}

/** 能删除：所有者或创建者（与后端 file/remove 一致） */
export function canDeleteFile(file: FileItem, userId: number): boolean {
    return file.userid === userId || file.created_id === userId
}

/** 文件的右键菜单；打开项的名称由使用方在 #item 里画（见 FilePage） */
export function fileMenu(file: FileItem, {userId, searching, selected, selectionCount, favorited}: FileMenuContext): DropdownOption[] {
    const owner = file.userid === userId
    const folder = file.type === 'folder'
    const head: DropdownOption[] = [{label: $L('打开'), command: 'open'}]
    if (searching) {
        head.push({label: $L('在上层文件夹中显示'), command: 'upper'})
    }
    head.push({label: selected ? $L('取消选择') : $L('选择'), command: 'select'})
    const edit: DropdownOption[] = [
        {label: $L('重命名'), command: 'rename'},
        {label: $L('复制'), command: 'copy', disabled: folder},
        {label: $L('剪切'), command: 'shear', disabled: !owner},
    ]
    const send: DropdownOption[] = [
        {label: favorited ? $L('取消收藏') : $L('收藏'), command: 'favorite', disabled: folder},
        {label: $L('发送'), command: 'send', disabled: folder},
    ]
    const link: DropdownOption[] = [
        {label: $L('链接'), command: 'link', disabled: folder},
        {label: $L('下载'), command: 'download', disabled: !file.ext || readonly(file, userId)},
    ]
    if (selectionCount > 1) {
        link.push({label: $L('打包下载'), command: 'pack', disabled: readonly(file, userId)})
    }
    const groups: DropdownOption[][] = [head, [{label: $L('新建'), children: newFileMenu()}]]
    // 有共享项时：共享、收藏、发送、链接、下载一组；没有时收藏、发送跟在剪切后面，链接、下载另起一组
    if (owner) {
        groups.push(edit, [{label: $L('共享'), command: 'share'}, ...send, ...link])
    } else if (file.share) {
        groups.push(edit, [{label: $L('退出共享'), command: 'leave'}, ...send, ...link])
    } else {
        groups.push([...edit, ...send], link)
    }
    groups.push([{label: $L('删除'), command: 'delete', danger: true, disabled: !canDeleteFile(file, userId)}])
    return joinMenuGroups(groups)
}

/** 多选操作条：打包下载显示（多于 1 项或含文件夹）、禁用（含只读项） */
export function selectionPack(files: readonly FileItem[]): {show: boolean, disabled: boolean} {
    return {
        show: files.length > 1 || files.some(file => file.type === 'folder'),
        disabled: files.some(file => file.permission < 1),
    }
}

interface ConfirmText {
    title: string
    content: string
}

function describe(files: readonly FileItem[]): {name: string, folder: boolean} {
    return {name: files[0]?.name ?? '', folder: files.every(file => file.type === 'folder')}
}

export function deleteConfirmText(files: readonly FileItem[]): ConfirmText {
    const {name, folder} = describe(files)
    let content: string
    if (files.length === 1) {
        content = folder ? $L('你确定要删除【(*)】文件夹吗？', name) : $L('你确定要删除【(*)】文件吗？', name)
    } else {
        content = folder ? $L('你确定要删除【(*)】等(*)个文件夹吗？', name, files.length) : $L('你确定要删除【(*)】等(*)个文件吗？', name, files.length)
    }
    return {title: folder ? $L('删除文件夹') : $L('删除文件'), content}
}

export function packConfirmText(files: readonly FileItem[]): ConfirmText {
    const {name, folder} = describe(files)
    let content: string
    if (files.length === 1) {
        content = folder ? $L('你确定要打包下载【(*)】文件夹吗？', name) : $L('你确定要打包下载【(*)】文件吗？', name)
    } else {
        content = folder ? $L('你确定要打包下载【(*)】等(*)个文件夹吗？', name, files.length) : $L('你确定要打包下载【(*)】等(*)个文件吗？', name, files.length)
    }
    return {title: $L('打包下载'), content}
}

/** 打包文件名（后端用作压缩包名称，推送进度时按它对上） */
export function packName(files: readonly FileItem[]): string {
    const {name, folder} = describe(files)
    if (files.length === 1) {
        return folder ? $L('打包下载【(*)】文件夹', name) : $L('打包下载【(*)】文件', name)
    }
    return folder ? $L('打包下载【(*)】等(*)个文件夹', name, files.length) : $L('打包下载【(*)】等(*)个文件', name, files.length)
}
