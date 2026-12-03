/**
 * 通用菜单：在任意位置弹出下拉菜单，使用处不用放 DooDropdown（如消息长按、任务字段的快捷操作），由 LayerHost 渲染
 *
 * openMenu({target: event.currentTarget as Element, items, onSelect: item => run(item.command)})
 *
 * - target：页面元素，或 {x, y} 一个位置（右键时的鼠标位置）；anchor：上下弹出时改贴这个外框的边（左右仍对齐 target）
 * - 菜单开着时对同一个元素再调一次是收起；换一个目标时先收起再在新位置弹出
 * - header：菜单项上方的自定义内容（如胶囊菜单的应用条），里面点了要收起时调 closeMenu
 * - grid：窄屏底部面板里菜单项排成宫格（菜单项要带 icon），桌面端照常；gridTitle 是宫格上方的小标题
 * - 文字由调用方用 $L 翻译好再传入；窄屏和 DooDropdown 一样改为底部操作面板
 */
import {ref, shallowRef, type Component} from 'vue'
import type {DropdownEntry, DropdownOption} from './dropdown'
import type {Placement, PointTarget} from './popper'

export interface MenuRequest {
    target: PointTarget
    items: DropdownEntry[]
    /** 上下弹出时贴这个外框的边，左右仍对齐 target（target 须为页面元素） */
    anchor?: Element
    /** 默认 bottom */
    placement?: Placement
    /** 菜单项上方的自定义内容 */
    header?: Component
    /** 窄屏底部面板排成宫格 */
    grid?: boolean
    /** 宫格上方的小标题 */
    gridTitle?: string
    onSelect?: (item: DropdownOption) => void
    onOpenChange?: (open: boolean) => void
}

/** 最近一次要弹出的菜单 */
export const menuRequest = shallowRef<MenuRequest | null>(null)
/** 菜单是否开着 */
export const menuOpen = ref(false)

export function openMenu(request: MenuRequest): void {
    const current = menuRequest.value
    if (menuOpen.value && current && request.target instanceof Element && request.target === current.target) {
        closeMenu()
        return
    }
    menuRequest.value = request
}

export function closeMenu(): void {
    menuOpen.value = false
}
