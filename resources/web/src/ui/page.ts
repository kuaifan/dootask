/**
 * 分页的页码排列
 */

export type PageItem = number | 'more'

/** 总页数（至少 1 页） */
export function pageCount(total: number, pageSize: number): number {
    return Math.max(1, Math.ceil(total / Math.max(1, pageSize)))
}

/** 首页、末页常显，当前页前后各 2 页，中间断开处为 'more'（省略号）；不超过 7 页全部显示，总格数固定为 7 */
export function pageItems(page: number, pages: number): PageItem[] {
    if (pages <= 7) {
        return Array.from({length: pages}, (_, i) => i + 1)
    }
    const start = Math.max(2, Math.min(page - 2, pages - 5))
    const end = Math.min(pages - 1, Math.max(page + 2, 6))
    const items: PageItem[] = [1]
    if (start > 2) {
        items.push('more')
    }
    for (let i = start; i <= end; i++) {
        items.push(i)
    }
    if (end < pages - 1) {
        items.push('more')
    }
    items.push(pages)
    return items
}
