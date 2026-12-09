/**
 * 输入框外观，DooInput、DooInputNumber、DooSelect 共用：尺寸变量、框的底色与描边、框外的前后缀
 */
import {inject, ref, type Ref} from 'vue'
import type {ButtonSize} from './button'
import {formItemKey} from './form'

/** 尺寸写成 CSS 变量，框和前后缀都从变量取 */
export const INPUT_SIZES: Record<ButtonSize, string> = {
    small: '[--input-font:var(--control-font-size-sm)] [--input-height:var(--control-height-sm)] [--input-padding:var(--control-padding-sm)] [--input-radius:var(--control-radius-sm)]',
    default: '[--input-font:var(--control-font-size-md)] [--input-height:var(--control-height-md)] [--input-padding:var(--control-padding-md)] [--input-radius:var(--control-radius-md)]',
    large: '[--input-font:var(--control-font-size-lg)] [--input-height:var(--control-height-lg)] [--input-padding:var(--control-padding-lg)] [--input-radius:var(--control-radius-lg)]',
}

/** 框：灰底无边框，悬停浅主色描边，聚焦主色描边并转为表面色底；所在表单项校验不通过时描边为红色 */
export function inputBoxClass(state: {disabled?: boolean, focused?: boolean, error?: boolean}): string {
    const base = 'h-(--input-height) rounded-(--input-radius) border px-(--input-padding) text-(length:--input-font) transition-[border-color,background-color] duration-200'
    if (state.disabled) {
        return `${base} cursor-not-allowed border-transparent bg-input-bg-disabled text-text-4`
    }
    const border = state.error ? 'border-danger' : state.focused ? 'border-input-border-focus' : 'border-transparent hover:border-input-border-hover'
    return `${base} ${border} ${state.focused ? 'bg-surface' : 'bg-input-bg'} text-text`
}

/** 所在表单项是否校验不通过（不在表单项里为 false） */
export function useFieldError(): Ref<boolean> {
    return inject(formItemKey, null)?.error ?? ref(false)
}

/**
 * 贴在框外的前后缀（单位文字、DooButton 或 DooSelect），用法：[INPUT_ADDON, 'rounded-l-(--input-radius)']
 * - 放 DooSelect 时不留内边距，选择框去掉自己的底色，直接画在前后缀的底色上（不成框中框）；
 *   圆角跟前后缀一致（外侧圆、贴输入框一侧直），悬停描边完整
 */
export const INPUT_ADDON = [
    'flex h-(--input-height) shrink-0 items-center whitespace-nowrap bg-fill-hover px-(--input-padding) text-(length:--input-font) text-text-2',
    'has-[>button]:bg-transparent has-[>button]:p-0 [&>button]:h-full [&>button]:rounded-[inherit]',
    'has-[[role=combobox]]:p-0 [&>div]:rounded-[inherit] [&_[role=combobox]]:rounded-[inherit] [&_[role=combobox]]:bg-transparent!',
].join(' ')
