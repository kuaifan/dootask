/**
 * 复选框、单选、开关共用的样式与单选组上下文
 */
import type {InjectionKey, Ref} from 'vue'

export type ChoiceValue = string | number

export type RadioGroupType = 'default' | 'button'

/** 单选组告诉单选项按圆点还是分段按钮渲染 */
export const radioGroupKey: InjectionKey<{type: Ref<RadioGroupType>, size: Ref<'sm' | 'md'>}> = Symbol('DooRadioGroup')

/**
 * 选项整行：文字与方块 / 圆点同一行，禁用时整行变淡（组禁用也能识别到）
 * 触屏下字号 16，用一个透明的伪元素把可点区域上下扩到 44 高（外观不变）
 */
export const CHOICE_LABEL = 'group/choice relative inline-flex min-h-[22px] cursor-pointer items-center gap-2 align-middle text-[14px] leading-[22px] text-text select-none has-disabled:cursor-not-allowed has-disabled:opacity-50 touch:min-h-6 touch:gap-2.5 touch:text-[16px] touch:leading-6 touch:before:absolute touch:before:inset-x-0 touch:before:top-1/2 touch:before:h-11 touch:before:-translate-y-1/2'

/** 方块 / 圆点：灰描边，悬停与选中变主色；焦点用柔和的外发光代替描边 */
export const CHOICE_BOX = 'flex size-4 touch:size-5 shrink-0 cursor-[inherit] items-center justify-center border-[1.5px] border-border-hover bg-surface outline-none transition-[border-color,background-color,box-shadow] duration-200 enabled:group-hover/choice:border-primary focus-visible:shadow-[0_0_0_3px_var(--color-focus-ring-soft)] data-[state=checked]:border-primary data-[state=checked]:bg-primary'

/** 复选框、单选组横排 / 竖排 */
export function choiceGroupClass(vertical: boolean): string {
    // 横排时与默认高度的输入框同一行对齐；触屏下行距拉开，相邻两行 44 高的可点区域不重叠
    return vertical
        ? 'inline-flex flex-col items-start gap-2.5 py-[5px] align-middle touch:gap-5 touch:py-2.5'
        : 'inline-flex min-h-(--control-height-md) flex-wrap items-center gap-x-6 gap-y-1.5 align-middle touch:gap-y-5'
}
