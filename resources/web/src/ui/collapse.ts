/**
 * 折叠面板的上下文与展开逻辑
 */
import type {InjectionKey, Ref} from 'vue'

export type CollapseName = string | number

export type CollapseValue = CollapseName | CollapseName[]

export const collapseKey: InjectionKey<{
    simple: Ref<boolean>
    isOpen: (name: CollapseName) => boolean
    toggle: (name: CollapseName) => void
}> = Symbol('DooCollapse')

export function isCollapseOpen(value: CollapseValue, name: CollapseName, accordion: boolean): boolean {
    return accordion ? value === name : ([] as CollapseName[]).concat(value).includes(name)
}

/** 点了某项后的新值：手风琴再点收起为 ''，否则在数组里加上 / 去掉 */
export function toggleCollapse(value: CollapseValue, name: CollapseName, accordion: boolean): CollapseValue {
    if (accordion) {
        return value === name ? '' : name
    }
    const list = ([] as CollapseName[]).concat(value).filter(item => item !== '')
    return list.includes(name) ? list.filter(item => item !== name) : [...list, name]
}
