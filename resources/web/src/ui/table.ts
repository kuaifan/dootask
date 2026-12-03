/**
 * DooTable 的列定义与取值、排序、尺寸工具
 */

export type TableAlign = 'left' | 'center' | 'right'
export type TableSortOrder = 'asc' | 'desc'
export type TableRowKey = string | number

export interface TableSort {
    key: string
    order: TableSortOrder
}

export interface TableColumn<T> {
    /** 列的唯一标识，也是默认取值字段与插槽名（#cell-key、#header-key） */
    key: string
    title?: string
    /** 固定宽度（同时作最小宽度）：表格放不下时不压窄，整体横向滚动 */
    width?: number
    /** 只给 minWidth 的是弹性列：按比例分剩余宽度，内容不撑宽（长文本折行） */
    minWidth?: number
    maxWidth?: number
    align?: TableAlign
    /** 单行省略，不参与撑宽 */
    ellipsis?: boolean
    /** 可点表头排序；传函数时为自定义升序比较 */
    sortable?: boolean | ((a: T, b: T) => number)
    /** 表头右边缘可拖动调整列宽（触屏不显示） */
    resizable?: boolean
    /** 取值函数，默认取 row[key]；排序与默认单元格内容都用它 */
    value?: (row: T) => unknown
}

/** 拖动调整列宽的下限 */
export const RESIZE_MIN_WIDTH = 48

/** 单元格的值 */
export function cellValue<T extends object>(row: T, column: TableColumn<T>): unknown {
    return column.value ? column.value(row) : (row as Record<string, unknown>)[column.key]
}

function isEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === ''
}

/** 升序比较：空值在前，数字按大小，其他按字符串自然顺序（'2' 在 '10' 前） */
export function compareValue(a: unknown, b: unknown): number {
    if (a === b) {
        return 0
    }
    if (isEmpty(a)) {
        return -1
    }
    if (isEmpty(b)) {
        return 1
    }
    if (typeof a === 'number' && typeof b === 'number') {
        return a - b
    }
    return String(a).localeCompare(String(b), undefined, {numeric: true})
}

/** 高度类尺寸：数字为 px，字符串原样（如 '50vh'），空为 undefined */
export function cssSize(value: number | string | undefined): string | undefined {
    if (value === undefined || value === '') {
        return undefined
    }
    return typeof value === 'number' ? `${value}px` : value
}

type Style = Record<string, string | number>

/**
 * 单元格内层 div 的宽度约束（列宽靠它撑住；原生表格上 th 的 width 只是建议值）
 * resized 为拖动后的宽度，定死；body 为内容单元格
 */
export function cellWidthStyle<T>(column: TableColumn<T>, resized: number | undefined, body: boolean): Style {
    if (resized) {
        const px = `${resized}px`
        return {width: px, minWidth: px, maxWidth: px}
    }
    // 省略列与只给 minWidth 的弹性列：内容单元格不参与撑宽，宽 0 + 撑满（最小宽度由表头保证）
    if (body && column.ellipsis) {
        return column.width ? {width: `${column.width}px`} : {width: 0, minWidth: '100%'}
    }
    if (body && column.minWidth && !column.width) {
        return {width: 0, minWidth: '100%'}
    }
    const style: Style = {}
    const minWidth = Math.max(column.width ?? 0, column.minWidth ?? 0)
    if (minWidth) {
        style.minWidth = `${minWidth}px`
    }
    if (column.maxWidth) {
        style.maxWidth = `${column.maxWidth}px`
    }
    return style
}
