/**
 * 任务自定义字段类型定义
 */
import {$L} from '@/i18n'

export type FieldType = 'text' | 'textarea' | 'number' | 'select' | 'multi_select' | 'date' | 'user' | 'checkbox' | 'url'

export type FieldScope = 'global' | 'project'

export interface FieldOption {
    id: string
    label: string
    color?: string
}

export interface FieldConfig {
    icon?: string
    max_length?: number
    placeholder?: string
    precision?: number
    unit?: string
    unit_position?: 'prefix' | 'suffix'
    min?: number | null
    max?: number | null
    options?: FieldOption[]
    include_time?: boolean
    multiple?: boolean
    scope?: 'project' | 'all'
}

export interface ProjectField {
    id: number
    project_id: number
    scope: FieldScope
    name: string
    type: FieldType
    description?: string | null
    config: FieldConfig
    default_value: unknown
    is_required: boolean
    show_in_card: boolean
    show_in_table: boolean
    sort: number
    userid: number
    enabled: boolean
    /** 在项目上下文中全局字段为只读 */
    readonly: boolean
    /** 已有任务数据时不可修改字段类型 */
    has_values?: boolean
    created_at?: string | null
}

export interface ProjectFieldDraft {
    id?: number
    project_id: number
    name: string
    type: FieldType
    description: string
    config: FieldConfig
    default_value: unknown
    is_required: boolean
    show_in_card: boolean
    show_in_table: boolean
}

export interface FieldUsage {
    task_count: number
    project_count: number
}

export interface MovePreviewKept {
    field_id: number
    name: string
    type: FieldType
    value: unknown
    display: string
    filtered_user_ids: number[]
    needs_refill: boolean
    field: ProjectField
}

export interface MovePreviewDropped {
    field_id: number
    name: string
    type: FieldType
    scope: FieldScope
    value: unknown
    display: string
}

export interface MovePreviewAdded {
    field_id: number
    field: ProjectField
    default_value: unknown
    default_display: string
    has_default: boolean
    is_required: boolean
    needs_input: boolean
}

export interface MoveFieldPreview {
    kept: MovePreviewKept[]
    dropped: MovePreviewDropped[]
    added: MovePreviewAdded[]
}

export const FIELD_TYPES: ReadonlyArray<FieldType> = [
    'text',
    'textarea',
    'number',
    'select',
    'multi_select',
    'date',
    'user',
    'checkbox',
    'url',
]

export function fieldTypeLabel(type: FieldType): string {
    switch (type) {
        case 'text': return $L('单行文本')
        case 'textarea': return $L('多行文本')
        case 'number': return $L('数字')
        case 'select': return $L('单选')
        case 'multi_select': return $L('多选')
        case 'date': return $L('日期')
        case 'user': return $L('成员')
        case 'checkbox': return $L('复选框')
        case 'url': return $L('链接')
    }
}
