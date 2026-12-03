/**
 * 拖动排序列表：给容器绑上 Sortable，松手后先把 DOM 放回原处，再按数据调整数组顺序（交给 Vue 重新渲染）
 *
 * const sortableRef = useSortable({handle: '[data-drag-handle]', disabled: () => !sortMode.value, onSorted: save})
 * <div :ref="sortableRef(tags)"><div v-for="tag in tags" :key="tag.id">...</div></div>
 *
 * - 每个数组对应一个固定的函数 ref，数组换掉（如重新加载）或容器换了时重新绑定
 * - disabled 变化时同步到所有实例；组件卸载时全部销毁
 */
import {onBeforeUnmount, watch} from 'vue'
import Sortable from 'sortablejs'

export interface SortableListOptions {
    /** 拖动把手的选择器，不给时整项可拖 */
    handle?: string
    /** 可拖动项的选择器，不给时容器的直接子元素都可拖 */
    draggable?: string
    disabled?: () => boolean
    onSorted?: () => void
}

/** 把 from 位置的项移到 to 位置 */
export function moveItem<T>(list: T[], from: number, to: number): void {
    list.splice(to, 0, ...list.splice(from, 1))
}

interface BoundSortable {
    sortable: Sortable
    list: unknown[]
    owner: (el: unknown) => void
}

export function useSortable(options: SortableListOptions = {}) {
    /** 按容器元素管实例：数组换新时同一容器直接换数据引用，不销毁重建（避免新旧 ref 交替调用时旧 destroy 清掉新实例） */
    const entries = new Map<HTMLElement, BoundSortable>()
    const refs = new WeakMap<unknown[], (el: unknown) => void>()
    const disabled = () => options.disabled?.() ?? false

    function create(el: HTMLElement, entry: {list: unknown[]}): Sortable {
        let next: Node | null = null
        return Sortable.create(el, {
            animation: 150,
            // 没给就不传键：Sortable 按「键在不在」补默认值，传 undefined 会把默认的 draggable（直接子元素）盖掉，变成全都拖不动
            ...options.handle && {handle: options.handle},
            ...options.draggable && {draggable: options.draggable},
            disabled: disabled(),
            onStart: ({item}) => {
                next = item.nextSibling
            },
            onEnd: ({item, from, oldDraggableIndex, newDraggableIndex}) => {
                from.insertBefore(item, next)
                if (oldDraggableIndex === undefined || newDraggableIndex === undefined || oldDraggableIndex === newDraggableIndex) {
                    return
                }
                moveItem(entry.list, oldDraggableIndex, newDraggableIndex)
                options.onSorted?.()
            },
        })
    }

    function release(el: HTMLElement, owner: (el: unknown) => void) {
        const entry = entries.get(el)
        if (entry && entry.owner === owner) {
            entry.sortable.destroy()
            entries.delete(el)
        }
    }

    function sortableRef(list: unknown[]): (el: unknown) => void {
        let fn = refs.get(list)
        if (!fn) {
            let boundEl: HTMLElement | null = null
            fn = el => {
                const nextEl = el instanceof HTMLElement ? el : null
                if (boundEl && boundEl !== nextEl) {
                    release(boundEl, fn!)
                    boundEl = null
                }
                if (!nextEl) {
                    return
                }
                const existing = entries.get(nextEl)
                if (existing) {
                    existing.list = list
                    existing.owner = fn!
                } else {
                    const entry: BoundSortable = {sortable: null as unknown as Sortable, list, owner: fn!}
                    entry.sortable = create(nextEl, entry)
                    entries.set(nextEl, entry)
                }
                boundEl = nextEl
            }
            refs.set(list, fn)
        }
        return fn
    }

    watch(disabled, value => entries.forEach(entry => entry.sortable.option('disabled', value)))
    onBeforeUnmount(() => {
        entries.forEach(entry => entry.sortable.destroy())
        entries.clear()
    })

    return sortableRef
}
