/**
 * DooSelect 与 DooOption / DooOptionGroup 之间的上下文
 */
import type {ComputedRef, InjectionKey, Ref} from 'vue'
import type {ChoiceValue} from './choice'

export interface SelectOption {
    id: number
    value: ChoiceValue
    disabled: boolean
    /** label，不传时为选项内容的文字 */
    text: string
    /** 本地搜索时是否匹配 */
    matched: boolean
    el?: HTMLElement
}

export interface SelectContext {
    narrow: Ref<boolean>
    query: Ref<string>
    /** 远程搜索：选项由使用方换，全部显示 */
    remote: ComputedRef<boolean>
    activeId: Ref<number | undefined>
    isSelected(value: ChoiceValue): boolean
    /** 登记选项，返回注销函数 */
    register(option: SelectOption): () => void
    choose(option: SelectOption): void
    hover(option: SelectOption): void
}

export const selectKey: InjectionKey<SelectContext> = Symbol('DooSelect')

/** 选项分组：组里的选项都不匹配时整组隐藏 */
export const optionGroupKey: InjectionKey<{register(option: SelectOption): () => void}> = Symbol('DooOptionGroup')

let seed = 0

export function nextOptionId(): number {
    return ++seed
}
