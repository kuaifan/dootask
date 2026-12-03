import {describe, expect, it, vi} from 'vitest'
import {post} from '@/api/client'
import {departmentNames, type ImportRow, importUsers, parsePreview} from './import'
import type {TeamDepartmentNode} from './team'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))
vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    post: vi.fn(),
}))

const row = (line: number, status: ImportRow['status']): ImportRow => ({
    line, email: `${line}@a.b`, nickname: 'n', password: 'p', profession: '', email_verity: 1, status, reason: '', department: [],
})

describe('批量导入', () => {
    it('预览：失败抛出原因，成功时每行补空部门', () => {
        expect(() => parsePreview({ret: 0, msg: '格式不对'})).toThrow('格式不对')
        expect(() => parsePreview(null)).toThrow('解析失败')
        const preview = parsePreview({ret: 1, data: {total: 1, valid: 1, invalid: 0, rows: [{...row(2, 'ok'), email_verity: true}]}})
        expect(preview.rows[0]).toMatchObject({department: [], email_verity: 1})
    })

    it('部门名', () => {
        const nodes = [{id: 1, name: 'A'}, {id: 2, name: 'B'}] as TeamDepartmentNode[]
        expect(departmentNames([2, 1, 9], nodes)).toBe('B, A')
        expect(departmentNames([], nodes)).toBe('-')
    })

    it('只提交可导入的行', async () => {
        vi.mocked(post).mockResolvedValue({data: {total: 1, success: 1}, msg: ''})
        const result = await importUsers([row(2, 'ok'), row(3, 'error')], false)
        expect(result.failed).toEqual([])
        const data = vi.mocked(post).mock.calls[0]![1] as {rows: {line: number}[], changepass: number}
        expect(data.rows.map(item => item.line)).toEqual([2])
        expect(data.changepass).toBe(0)
    })
})
