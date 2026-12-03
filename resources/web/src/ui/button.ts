/**
 * 按钮的上下文：按钮组统一尺寸、弹窗底部统一成弹窗按钮的样式
 */
import type {InjectionKey, Ref} from 'vue'

export type ButtonSize = 'small' | 'default' | 'large'

export type ButtonType = 'default' | 'primary' | 'danger' | 'warning' | 'text' | 'dashed'

/**
 * 弹窗底部的按钮样式（size 不起作用）
 * - modal：DooModal 宽屏底部，高 36 圆角块，最小宽 88
 * - dialog：对话框宽屏底部，同上但最小宽 68（对话框按钮文字短）
 * - narrow：窄屏底部，高 48 胶囊，铺满所在格子
 * - narrow-quiet：窄屏竖排时，灰底的次要按钮（取消等）只留文字、矮一档
 */
export type ButtonLook = 'modal' | 'dialog' | 'narrow' | 'narrow-quiet'

export const buttonGroupKey: InjectionKey<{size: Ref<ButtonSize | undefined>}> = Symbol('DooButtonGroup')

export const buttonLookKey: InjectionKey<Ref<ButtonLook | undefined>> = Symbol('DooButtonLook')
