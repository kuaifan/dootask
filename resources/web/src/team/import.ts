/**
 * 批量导入用户：预览接口（users/import/preview，上传文件逐行解析）→ 勾选行批量设部门 / 邮箱认证 → users/import
 */
import {post} from '@/api/client'
import {$L} from '@/i18n'
import type {TeamDepartmentNode} from './team'

export interface ImportRow {
    line: number
    email: string
    nickname: string
    password: string
    profession: string
    email_verity: number
    status: 'ok' | 'error'
    reason: string
    /** 前端逐行设置的部门，默认空 */
    department: number[]
}

export interface ImportPreview {
    total: number
    valid: number
    invalid: number
    rows: ImportRow[]
}

export interface ImportResult {
    total: number
    success: number
    failed: {line: number, email: string, reason: string}[]
}

/** 上传组件拿到的原始响应 → 预览；失败时抛出带原因的错误 */
export function parsePreview(response: unknown): ImportPreview {
    const res = (response ?? {}) as {ret?: number, msg?: string, data?: Omit<ImportPreview, 'rows'> & {rows?: Omit<ImportRow, 'department'>[]}}
    if (res.ret !== 1 || !res.data) {
        throw new Error(res.msg || $L('解析失败'))
    }
    return {
        ...res.data,
        rows: (res.data.rows ?? []).map(row => ({...row, email_verity: row.email_verity ? 1 : 0, department: []})),
    }
}

export const rowImportable = (row: ImportRow) => row.status === 'ok'

/** 部门列：按部门列表取名字，逗号分隔 */
export function departmentNames(ids: readonly number[], nodes: readonly TeamDepartmentNode[]): string {
    const names = ids.flatMap(id => nodes.find(node => node.id === id)?.name ?? [])
    return names.length > 0 ? names.join(', ') : '-'
}

export async function importUsers(rows: readonly ImportRow[], changepass: boolean): Promise<ImportResult> {
    const {data} = await post<ImportResult>('users/import', {
        rows: rows.filter(rowImportable).map(({line, email, nickname, password, profession, department, email_verity}) => ({
            line,
            email,
            nickname,
            password,
            profession: profession || '',
            department,
            email_verity,
        })),
        changepass: changepass ? 1 : 0,
    })
    return {...data, failed: data.failed ?? []}
}
