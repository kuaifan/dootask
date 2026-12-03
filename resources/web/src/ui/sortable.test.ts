import {effectScope} from 'vue'
import {afterEach, describe, expect, it, vi} from 'vitest'
import Sortable from 'sortablejs'
import {moveItem, useSortable} from './sortable'

vi.mock('sortablejs', () => {
    const instances: Array<{el: HTMLElement, options: Record<string, unknown>, destroyed: boolean, destroy: ReturnType<typeof vi.fn>, option: ReturnType<typeof vi.fn>}> = []
    return {
        default: {
            create: vi.fn((el: HTMLElement, options: Record<string, unknown>) => {
                const inst = {
                    el,
                    options,
                    destroyed: false,
                    destroy: vi.fn(() => {
                        inst.destroyed = true
                    }),
                    option: vi.fn(),
                }
                instances.push(inst)
                return inst
            }),
            __instances: instances,
        },
    }
})

type MockSortable = typeof Sortable & {
    __instances: Array<{el: HTMLElement, options: Record<string, unknown>, destroyed: boolean, destroy: ReturnType<typeof vi.fn>, option: ReturnType<typeof vi.fn>}>
}

afterEach(() => {
    vi.clearAllMocks()
    ;(Sortable as MockSortable).__instances.length = 0
})

it('moveItem 把项移到新位置', () => {
    const list = ['a', 'b', 'c', 'd']
    moveItem(list, 0, 2)
    expect(list).toEqual(['b', 'c', 'a', 'd'])
    moveItem(list, 3, 0)
    expect(list).toEqual(['d', 'b', 'c', 'a'])
})

describe('useSortable', () => {
    it('同一容器换新数组时，即使新 ref 先绑定、旧 ref 后解绑也不销毁实例且排序操作落到新数组', () => {
        const scope = effectScope()
        const onSorted = vi.fn()
        const sortableRef = scope.run(() => useSortable({draggable: '[data-id]', onSorted}))!
        const el = document.createElement('div')
        const child = document.createElement('div')
        el.appendChild(child)

        const list1 = ['a', 'b', 'c']
        const list2 = ['x', 'y', 'z']
        const fn1 = sortableRef(list1)
        const fn2 = sortableRef(list2)

        fn1(el)
        expect((Sortable as MockSortable).__instances).toHaveLength(1)
        // 新 ref 先绑到同一个 el，旧 ref 后解绑（null）
        fn2(el)
        fn1(null)

        const [inst] = (Sortable as MockSortable).__instances
        expect((Sortable as MockSortable).__instances).toHaveLength(1)
        expect(inst!.destroyed).toBe(false)

        // 模拟拖动结束：应当改的是 list2 而不是 list1
        const onStart = inst!.options['onStart'] as (event: {item: HTMLElement}) => void
        const onEnd = inst!.options['onEnd'] as (event: {item: HTMLElement, from: HTMLElement, oldDraggableIndex: number, newDraggableIndex: number}) => void
        onStart({item: child})
        onEnd({item: child, from: el, oldDraggableIndex: 0, newDraggableIndex: 2})
        expect(list1).toEqual(['a', 'b', 'c'])
        expect(list2).toEqual(['y', 'z', 'x'])
        expect(onSorted).toHaveBeenCalledTimes(1)

        scope.stop()
    })

    it('元素真正卸载（null）时销毁实例', () => {
        const scope = effectScope()
        const sortableRef = scope.run(() => useSortable())!
        const el = document.createElement('div')
        const fn = sortableRef(['a', 'b'])

        fn(el)
        fn(null)
        expect((Sortable as MockSortable).__instances[0]!.destroyed).toBe(true)
        scope.stop()
    })
})
