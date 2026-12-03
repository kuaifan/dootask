import {describe, expect, it, vi} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {
    CACHE_VERSION,
    DEFAULT_FILTERS,
    cachedFilters,
    collabDownloadPath,
    collabIcon,
    collabKey,
    collabName,
    collabSummary,
    collabTime,
    collabTypeText,
    requestParams,
    sourcePath,
    type CollabFile,
} from './collaboration'

vi.mock('@/i18n', () => ({
    $L: (text: string, ...args: unknown[]) => args.reduce<string>((result, arg) => result.replace('(*)', String(arg)), text),
}))

const file = (extra: Partial<CollabFile> = {}): CollabFile => ({
    attachment_id: 0,
    attachment_source: 'file_message',
    attachment_position: 0,
    generated_name: false,
    msg_id: 9,
    dialog_id: 3,
    name: '方案.docx',
    ext: 'docx',
    size: 100,
    image_url: '',
    width: -1,
    height: -1,
    file_type: 'document',
    source_type: 'group',
    source_name: '研发群',
    project_id: 0,
    project_name: '',
    task_id: 0,
    task_name: '',
    sender: {userid: 2},
    created_at: '2026-11-15 09:05:00',
    ...extra,
})

describe('缓存', () => {
    const cache = {version: CACHE_VERSION, userId: 5, params: {...DEFAULT_FILTERS, scope: 'project', projectId: '7'}, list: [], next_cursor: 0, has_more: false}

    it('版本、用户、取值都对得上才用', () => {
        expect(cachedFilters(cache, 5)).toEqual({...DEFAULT_FILTERS, scope: 'project', projectId: 7})
        expect(cachedFilters(cache, 6)).toBeNull()
        expect(cachedFilters({...cache, version: 0}, 5)).toBeNull()
        expect(cachedFilters({...cache, params: {...cache.params, fileType: 'pdf'}}, 5)).toBeNull()
        expect(cachedFilters({...cache, list: null}, 5)).toBeNull()
        expect(cachedFilters(undefined, 5)).toBeNull()
    })

    it('项目 ID 非法时为 0', () => {
        expect(cachedFilters({...cache, params: {...cache.params, projectId: -3}}, 5)?.projectId).toBe(0)
    })
})

describe('显示', () => {
    it('接口参数：我发送的带上自己的 ID', () => {
        expect(requestParams({...DEFAULT_FILTERS, senderScope: 'mine'}, 5)).toMatchObject({sender_id: 5, scope: 'all'})
        expect(requestParams(DEFAULT_FILTERS, 5).sender_id).toBe(0)
    })

    it('标识、图标、类型文字', () => {
        expect(collabKey(file())).toBe('message-9')
        expect(collabKey(file({attachment_id: 4}))).toBe('attachment-4')
        expect(collabIcon(file({ext: 'pdf'}))).toBe('pdf')
        expect(collabIcon(file({file_type: 'sheet'}))).toBe('excel')
        expect(collabIcon(file({file_type: 'other'}))).toBe('file')
        expect(collabTypeText(file())).toBe('文档 · DOCX')
    })

    it('内嵌图片名称为"聊天图片 (时间 #序号)"', () => {
        const image = file({attachment_source: 'inline_image', generated_name: true, attachment_position: 1, created_at: '2026-11-15 09:05:30'})
        expect(collabName(image)).toBe('聊天图片 2026-11-15 09:05 #2')
        expect(collabName(file())).toBe('方案.docx')
    })

    it('来源路径', () => {
        expect(sourcePath(file({source_type: 'task', project_name: '官网', task_name: '首页'}))).toBe('官网 / 首页')
        expect(sourcePath(file({source_type: 'private'}))).toBe('个人会话')
    })

    it('时间：今天、昨天、更早', () => {
        const now = dayjs('2026-11-15 12:00:00')
        expect(collabTime('2026-11-15 09:05:00', now)).toBe('09:05')
        expect(collabTime('2026-11-14 23:10:00', now)).toBe('昨天 23:10')
        expect(collabTime('2026-03-02 08:00:00', now)).toBe('2026-03-02 08:00')
        expect(collabTime('', now)).toBe('-')
    })

    it('下载地址：内嵌图片走附件下载', () => {
        expect(collabDownloadPath(file())).toBe('dialog/msg/download?msg_id=9')
        expect(collabDownloadPath(file({attachment_source: 'inline_image', attachment_id: 4}))).toBe('file/collaboration/download?attachment_id=4')
    })

    it('概要行', () => {
        expect(collabSummary(DEFAULT_FILTERS, '').title).toBe('全部协作文件')
        expect(collabSummary({...DEFAULT_FILTERS, scope: 'project', projectSource: 'task'}, '').title).toBe('全部项目 · 任务文件')
        expect(collabSummary({...DEFAULT_FILTERS, scope: 'project'}, '官网').title).toBe('官网 · 全部文件')
        expect(collabSummary({...DEFAULT_FILTERS, scope: 'conversation', conversationType: 'group'}, '').title).toBe('普通群聊文件')
    })
})
