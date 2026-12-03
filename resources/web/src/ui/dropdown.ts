/**
 * 下拉菜单的数据结构与 DooDropdown → DooDropdownList 的共享上下文
 */
import type {Component, InjectionKey, Ref, VNode} from 'vue'
import {useEventListener} from '@vueuse/core'

export interface DropdownOption {
    label: string
    icon?: Component
    /** 左侧头像，代替图标（如 () => h(UserAvatar, {userid, size: 20, dot: false})） */
    avatar?: () => VNode
    /** 左侧颜色色块，代替图标 */
    color?: string
    /** 文字下方的预览图（如加号菜单里可能要发的照片） */
    image?: string
    command?: string | number
    disabled?: boolean
    danger?: boolean
    /** 右侧对勾 */
    checked?: boolean
    /** 右侧灰字 */
    hint?: string
    /** 上方分隔线 */
    divided?: boolean
    children?: DropdownEntry[]
}

/** 分组标题 */
export interface DropdownGroup {
    group: string
    divided?: boolean
}

export type DropdownEntry = DropdownOption | DropdownGroup

export interface DropdownContext {
    zIndex: Ref<number>
    narrow: Ref<boolean>
    maxHeight: Ref<number | undefined>
    size: Ref<'small' | 'default' | 'large'>
    /** 使用方 #item 插槽对这一项的输出 */
    renderItem(item: DropdownOption): VNode[] | undefined
    select(item: DropdownOption, event: Event): void
    /** 悬停触发：指针进出菜单（含子菜单） */
    enter(): void
    leave(event: PointerEvent): void
}

export const dropdownKey: InjectionKey<DropdownContext> = Symbol('dropdown')

/** 菜单外壳：根菜单与子菜单共用 */
export const MENU_CLASS = 'doo-popper max-h-(--reka-popper-available-height) overflow-y-auto overscroll-contain rounded-block bg-surface-overlay p-1 shadow-md outline-none'
/** 宽度按内容走，最小宽度只防两三个字的短菜单发挤 */
export const MENU_AUTO_WIDTH = 'min-w-[128px] max-w-[280px]'

/** 指定了最大高度时仍不超过可用空间（上下都放不下时菜单内滚动，不伸出窗口） */
export function menuMaxHeight(maxHeight: number | undefined): string | undefined {
    return maxHeight ? `min(${maxHeight}px, var(--reka-popper-available-height))` : undefined
}

/** 按组拼成菜单：空组跳过，每组（第一组除外）的首项上方加分隔线 */
export function joinMenuGroups(groups: DropdownOption[][]): DropdownOption[] {
    const items: DropdownOption[] = []
    for (const group of groups) {
        group.forEach((item, index) => items.push({...item, divided: index === 0 && items.length > 0}))
    }
    return items
}

/**
 * 用 openAt 摆在列表项旁边的菜单：列表一滚动就收起
 * - 只认包含 within 元素的滚动区（列表、外层容器、整页）；菜单自己（窄屏是底部面板）里的滚动不算，否则手指在面板里一滑就关
 */
export function useCloseMenuOnScroll(within: () => Element | null | undefined, open: () => boolean, close: () => void): void {
    useEventListener(window, 'scroll', (event: Event) => {
        const target = event.target
        const el = within()
        if (open() && (target === document || (target instanceof Node && !!el && target.contains(el)))) {
            close()
        }
    }, {capture: true, passive: true})
}
