/**
 * 网格框选（鼠标）：在列表空白处按下拖出选框，选中与选框相交的文件项（带 data-id 的元素）
 * - 按住 Ctrl / ⌘ 在原有选中项上追加，否则开始时先清空
 * - 选框限制在列表内容范围内；拖动超过 3px 才算框选，框选后的那一次点击不再传下去
 * - 起点在文件项（含其上的菜单按钮、勾选框）、输入框、按钮上时不开始；指针离开列表时结束
 *
 * const drag = useDragSelect({container, enabled: () => mode === 'block', selection, onStart: closeMenu})
 * <div ref="container" class="relative" @pointerdown="drag.down" @pointermove="drag.move" @pointerup="drag.end" @pointercancel="drag.end" @pointerleave="drag.leave">
 *     <div v-if="drag.box.value" :style="drag.style.value" />
 */
import {computed, ref, type Ref, type ShallowRef} from 'vue'

const DRAG_THRESHOLD = 3

interface Box {
    left: number
    top: number
    width: number
    height: number
}

export interface DragSelectOptions {
    container: Readonly<ShallowRef<HTMLElement | null>>
    enabled: () => boolean
    selection: Ref<number[]>
    onStart?: () => void
}

export function useDragSelect({container, enabled, selection, onStart}: DragSelectOptions) {
    const box = ref<Box | null>(null)
    let start = {x: 0, y: 0}
    let bounds = {width: 0, height: 0}
    let base: number[] = []
    let pointerId = -1
    let moved = false

    const style = computed(() => box.value && {
        left: `${box.value.left}px`,
        top: `${box.value.top}px`,
        width: `${box.value.width}px`,
        height: `${box.value.height}px`,
    })

    /** 指针在列表内容坐标系（含滚动）里的位置，限制在内容范围内 */
    function pointOf(element: HTMLElement, event: PointerEvent) {
        const rect = element.getBoundingClientRect()
        return {
            x: Math.min(Math.max(event.clientX - rect.left + element.scrollLeft, 0), bounds.width),
            y: Math.min(Math.max(event.clientY - rect.top + element.scrollTop, 0), bounds.height),
        }
    }

    function update(element: HTMLElement, area: Box) {
        const rect = element.getBoundingClientRect()
        const picked = new Set(base)
        for (const item of element.querySelectorAll<HTMLElement>('[data-id]')) {
            const itemRect = item.getBoundingClientRect()
            const left = itemRect.left - rect.left + element.scrollLeft
            const top = itemRect.top - rect.top + element.scrollTop
            const hit = left <= area.left + area.width && left + itemRect.width >= area.left
                && top <= area.top + area.height && top + itemRect.height >= area.top
            const id = Number(item.dataset['id'])
            // 新建中的临时项（ID 不是正数）不参与
            if (hit && id > 0) {
                picked.add(id)
            }
        }
        selection.value = [...picked]
    }

    function down(event: PointerEvent) {
        const element = container.value
        if (!element || !enabled() || event.pointerType !== 'mouse' || event.button !== 0) {
            return
        }
        if ((event.target as Element).closest('[data-id], input, textarea, button')) {
            return
        }
        onStart?.()
        bounds = {width: element.scrollWidth, height: element.scrollHeight}
        start = pointOf(element, event)
        box.value = {left: start.x, top: start.y, width: 0, height: 0}
        moved = false
        base = event.ctrlKey || event.metaKey ? [...selection.value] : []
        if (base.length === 0 && selection.value.length > 0) {
            selection.value = []
        }
        pointerId = event.pointerId
        element.setPointerCapture(pointerId)
        event.preventDefault()
    }

    function move(event: PointerEvent) {
        const element = container.value
        if (!element || !box.value || event.pointerId !== pointerId) {
            return
        }
        const point = pointOf(element, event)
        const area = {
            left: Math.min(start.x, point.x),
            top: Math.min(start.y, point.y),
            width: Math.abs(start.x - point.x),
            height: Math.abs(start.y - point.y),
        }
        box.value = area
        if (!moved && (area.width > DRAG_THRESHOLD || area.height > DRAG_THRESHOLD)) {
            moved = true
        }
        if (moved) {
            update(element, area)
        }
    }

    function end(event?: PointerEvent) {
        if (!box.value || (event && event.pointerId !== pointerId)) {
            return
        }
        const element = container.value
        if (moved && element) {
            // 拦下框选后的那次点击（松手时触发，下一轮事件循环前撤掉）
            const stop = (click: MouseEvent) => click.stopPropagation()
            element.addEventListener('click', stop, {capture: true})
            setTimeout(() => element.removeEventListener('click', stop, {capture: true}))
        }
        cancel()
    }

    /** 结束框选，不再改选中项（切到表格视图、页面切走时） */
    function cancel() {
        const element = container.value
        if (element?.hasPointerCapture(pointerId)) {
            element.releasePointerCapture(pointerId)
        }
        box.value = null
        base = []
        pointerId = -1
        moved = false
    }

    return {box, style, down, move, end, leave: end, cancel}
}
