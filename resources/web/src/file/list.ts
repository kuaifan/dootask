/**
 * 文件列表的取数规则（纯函数）：当前文件夹显示哪些、怎么排、面包屑路径、刷新时清掉哪些过期缓存、缩略图
 */
import {$L} from '@/i18n'
import {fitImage} from '@/media/fit-image'
import type {FileItem} from './store'

/** 板块：我的文件、共享文件、协作文件 */
export type FileBoard = 'mine' | 'shared' | 'collaboration'

const BOARDS: FileBoard[] = ['mine', 'shared', 'collaboration']

export function isFileBoard(value: unknown): value is FileBoard {
    return BOARDS.includes(value as FileBoard)
}

/** 共享文件板块根目录的来源筛选：全部、我共享的、共享给我的 */
export type SharedSource = 'all' | 'byme' | 'tome'

/** 从接口拉列表的板块（协作文件走自己的接口） */
export type FileScope = 'mine' | 'shared'

const IMAGE_EXTS = ['jpg', 'jpeg', 'webp', 'png', 'gif', 'bmp']

/** 网格缩略图边长 */
const THUMB_SIZE = 80

/** 有自己名称的类型（表格「类型」列），其余显示扩展名 */
const TYPE_NAMES: Record<string, string> = {
    folder: '文件夹',
    document: '文本',
    drawio: '图表',
    mind: '导图',
}

/** 产品名不翻译 */
const BRAND_NAMES: Record<string, string> = {
    word: 'Word',
    excel: 'Excel',
    ppt: 'PPT',
}

export function fileTypeName(file: Pick<FileItem, 'type' | 'ext'>): string {
    const name = TYPE_NAMES[file.type]
    return name ? $L(name) : BRAND_NAMES[file.type] ?? (file.ext || file.type).toUpperCase()
}

/** 名称带扩展名 */
export function fileFullName(file: Pick<FileItem, 'name' | 'ext'>): string {
    return file.ext ? `${file.name}.${file.ext}` : file.name
}

export interface VisibleOptions {
    pid: number
    board: FileScope
    source: SharedSource
    /** 搜索关键词（已去掉首尾空格） */
    keyword: string
    userId: number
}

/**
 * 列表里显示的文件
 * - 搜索时：名称包含关键词的所有缓存文件，不限文件夹
 * - 否则只显示当前文件夹；根目录按板块分：我的文件 = 我拥有的全部（含已共享出去的），
 *   共享文件 = 别人共享给我的 + 我共享出去的，再按来源筛选
 * - 文件夹在前，再按名称排
 */
export function visibleFiles(files: readonly FileItem[], {pid, board, source, keyword, userId}: VisibleOptions): FileItem[] {
    const list = files.filter(file => {
        if (keyword) {
            return file.name.includes(keyword)
        }
        if (file.pid !== pid) {
            return false
        }
        if (pid > 0) {
            return true
        }
        const mine = file.userid === userId
        if (board === 'mine') {
            return mine
        }
        if (mine && !file.share) {
            return false
        }
        return source === 'byme' ? mine : source === 'tome' ? !mine : true
    })
    return list.sort(compareFiles)
}

function compareFiles(a: FileItem, b: FileItem): number {
    const folder = Number(b.type === 'folder') - Number(a.type === 'folder')
    if (folder !== 0) {
        return folder
    }
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

/** 面包屑：从根到当前文件夹（缓存里找不到上级或没有权限时到此为止） */
export function folderPath(files: readonly FileItem[], pid: number): FileItem[] {
    const path: FileItem[] = []
    const seen = new Set<number>()
    while (pid > 0 && !seen.has(pid)) {
        seen.add(pid)
        const folder = files.find(file => file.id === pid && file.permission > -1)
        if (!folder) {
            break
        }
        path.unshift(folder)
        pid = folder.pid
    }
    return path
}

export interface LoadedRange {
    pid: number
    scope: FileScope
    /** 本次接口返回的 ID */
    ids: ReadonlySet<number>
    userId: number
}

/**
 * 拉完一个文件夹后，这个缓存项还留不留：只清掉本次拉取范围内、但结果里已经没有的
 * - 其他文件夹的不动；子文件夹清它自己的内容
 * - 根目录只清当前板块的：我的文件板块保留别人共享给我的，共享文件板块保留我的私有文件
 */
export function keepAfterLoad(file: FileItem, {pid, scope, ids, userId}: LoadedRange): boolean {
    if (file.pid !== pid || ids.has(file.id)) {
        return true
    }
    if (pid > 0) {
        return false
    }
    const mine = file.userid === userId
    return scope === 'mine' ? !mine : mine && !file.share
}

export function isImageFile(file: Pick<FileItem, 'type' | 'ext'>): boolean {
    return file.type !== 'folder' && IMAGE_EXTS.includes((file.ext || '').toLowerCase())
}

/** 网格里的缩略图地址：图片文件按 80px 正方形裁切（有原始宽高时才裁），不是图片为空 */
export function fileThumb(file: FileItem): string {
    if (!file.image_url || !isImageFile(file)) {
        return ''
    }
    const width = Number(file.image_width)
    const height = Number(file.image_height)
    if (!(width > 0 && height > 0)) {
        return file.image_url
    }
    return fitImage(file.image_url, width, height, {max: THUMB_SIZE, ratio: 1, percentage: `${THUMB_SIZE * 3}x0`}).src
}

/** 文件名里不能有的字符：\ / : * ? " < > | */
export function cleanFileName(name: string): string {
    return name.replace(/[\\/:*?"<>|]/g, '')
}
