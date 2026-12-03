/**
 * 标签页的上下文：DooTabPane 挂载时登记自己，DooTabs 按登记的面板渲染标签栏
 */
import type {InjectionKey, Ref} from 'vue'
import type {BadgeType} from './badge'

export type TabName = string | number

export interface TabPaneInfo {
    /** 面板自己的 id，标签与面板互相关联用 */
    id: string
    el: Readonly<Ref<HTMLElement | null>>
    props: {
        name: TabName
        label?: string
        count?: number
        countType?: BadgeType
        disabled?: boolean
    }
}

export const tabsKey: InjectionKey<{
    active: Ref<TabName | undefined>
    register: (pane: TabPaneInfo) => void
    unregister: (pane: TabPaneInfo) => void
}> = Symbol('DooTabs')
