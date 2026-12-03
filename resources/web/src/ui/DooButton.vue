<script setup lang="ts">
/**
 * 按钮
 * - type：default 灰底（次要操作）、primary 主色、danger 红色、warning 橙色、text 无底色的文字按钮、dashed 虚线框
 * - plain：彩色按钮改为浅色底 + 彩色字（primary / danger / warning 有效）
 * - size：small 28 / default 32 / large 40；在按钮组里跟随 DooButtonGroup 的 size（自己写了以自己为准）；
 *   放在弹窗底部时由底部统一成弹窗按钮的样式，size 不起作用
 * - icon：lucide 图标，放在文字前；只有图标没有文字时自动变成正方形（circle 时为圆形）
 * - block 撑满一行；circle 圆角拉满（有文字时为胶囊）
 * - loading 时转圈（替换图标）且不响应点击；disabled 保持原色调变淡；需要二次确认的包一层 DooPopover confirm
 */
import {Comment, computed, inject, useSlots, type Component, type VNode} from 'vue'
import DooIcon from './DooIcon.vue'
import {buttonGroupKey, buttonLookKey, type ButtonSize, type ButtonType} from './button'

const {type = 'default', size, htmlType = 'button', ...props} = defineProps<{
    type?: ButtonType
    plain?: boolean
    size?: ButtonSize
    icon?: Component
    block?: boolean
    circle?: boolean
    loading?: boolean
    disabled?: boolean
    /** 原生 button 的 type（表单里要提交时用 submit） */
    htmlType?: 'button' | 'submit' | 'reset'
}>()

const emit = defineEmits<{
    click: [event: MouseEvent]
}>()

defineSlots<{
    default?(): unknown
}>()

const slots = useSlots()

/** 插槽里有没有实际内容：`<template v-if>` 不成立时插槽还在，但只渲染出注释节点，这时按只有图标处理 */
function hasContent(nodes: VNode[] | undefined): boolean {
    return !!nodes?.some(node => node.type !== Comment && (!Array.isArray(node.children) || hasContent(node.children as VNode[])))
}

/** 渲染时调用（插槽内容不是响应式的，不能放进 computed） */
const filled = () => hasContent(slots.default?.())

const group = inject(buttonGroupKey, null)
const look = inject(buttonLookKey, null)

const SIZES = {
    small: 'h-(--control-height-sm) gap-1 rounded-(--control-radius-sm) px-2.5 text-(length:--control-font-size-sm)',
    default: 'h-(--control-height-md) gap-1.5 rounded-(--control-radius-md) px-3.5 text-(length:--control-font-size-md)',
    large: 'h-(--control-height-lg) gap-1.5 rounded-(--control-radius-lg) px-[18px] text-(length:--control-font-size-lg)',
}
const ICON_ONLY = {
    small: 'w-(--control-height-sm) px-0',
    default: 'w-(--control-height-md) px-0',
    large: 'w-(--control-height-lg) px-0',
}
const LOOKS = {
    'modal': 'h-9 min-w-[88px] gap-1.5 rounded-block px-[18px] text-[14px]',
    'dialog': 'h-9 min-w-[68px] gap-1.5 rounded-block px-[18px] text-[14px]',
    'narrow': 'h-12 w-full min-w-0 gap-1.5 rounded-[24px] px-4 text-[16px] font-semibold',
    'narrow-quiet': 'h-12 w-full min-w-0 gap-1.5 rounded-[24px] px-4 text-[16px] font-semibold',
}

// 底色与文字色；可交互时再加悬停 / 按下
const COLORS = {
    default: 'bg-fill-button text-text',
    primary: 'bg-primary',
    danger: 'bg-danger',
    warning: 'bg-warning',
    text: 'bg-transparent text-text-2',
    dashed: 'border border-dashed border-border bg-transparent text-text-2',
}
const PLAIN_COLORS = {
    primary: 'bg-primary-soft text-primary-text',
    danger: 'bg-danger-soft text-danger-text',
    warning: 'bg-warning-soft text-warning-text',
}
const STATES = {
    default: 'hover:bg-fill-button-hover active:bg-fill-button-pressed',
    primary: 'hover:bg-primary-hover active:bg-primary-pressed',
    danger: 'hover:bg-danger-hover active:bg-danger-pressed',
    warning: 'hover:bg-warning-hover active:bg-warning-pressed',
    text: 'hover:bg-fill-hover hover:text-text active:bg-fill-pressed',
    dashed: 'hover:border-primary hover:text-primary-text active:bg-fill-pressed',
}
const PLAIN_STATES = {
    primary: 'hover:bg-primary-soft-hover active:opacity-80',
    danger: 'hover:bg-danger-soft-hover active:opacity-80',
    warning: 'hover:bg-warning-soft-hover active:opacity-80',
}
// 按钮组里实色按钮之间的 1px 缝用同色半透明填上（深色底上透出一道黑线太显眼）；按钮外面包了一层（如 DooDropdown）时看外层
const GROUP_SEAMS = {
    primary: 'not-first:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-primary)_60%,transparent)] [:not(:first-child)>&]:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-primary)_60%,transparent)]',
    danger: 'not-first:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-danger)_60%,transparent)] [:not(:first-child)>&]:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-danger)_60%,transparent)]',
    warning: 'not-first:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-warning)_60%,transparent)] [:not(:first-child)>&]:shadow-[-1px_0_0_color-mix(in_srgb,var(--color-warning)_60%,transparent)]',
}

const currentSize = computed(() => size ?? group?.size.value ?? 'default')
const currentLook = computed(() => look?.value)
const interactive = computed(() => !props.disabled && !props.loading)
const quiet = computed(() => currentLook.value === 'narrow-quiet' && type === 'default')
const colored = computed(() => type === 'primary' || type === 'danger' || type === 'warning' ? type : null)

function classes(iconOnly: boolean) {
    const plain = props.plain && colored.value
    const list = [
        type === 'dashed' ? '' : 'border-0',
        currentLook.value ? LOOKS[currentLook.value] : SIZES[currentSize.value],
        plain ? PLAIN_COLORS[plain] : COLORS[type],
    ]
    if (iconOnly && !currentLook.value) {
        list.push(ICON_ONLY[currentSize.value])
    }
    if (props.block) {
        list.push('flex w-full')
    }
    if (props.circle) {
        list.push('rounded-full')
    }
    if (quiet.value) {
        list.push('h-10 bg-transparent text-[15px] font-medium text-text-2')
    }
    if (interactive.value) {
        if (quiet.value) {
            list.push('active:bg-fill-pressed')
        } else if (currentLook.value === 'narrow') {
            list.push(STATES[type], 'active:opacity-80')
        } else {
            list.push(plain ? PLAIN_STATES[plain] : STATES[type])
        }
    }
    if (group) {
        list.push('focus-visible:relative focus-visible:z-1')
        if (colored.value && !props.plain) {
            list.push(GROUP_SEAMS[colored.value])
        }
        if (type === 'dashed') {
            list.push('[[data-type=dashed]+&]:-ml-px')
        }
    }
    return list
}

const spinnerSize = computed(() => {
    if (currentLook.value) {
        return 'size-4'
    }
    return currentSize.value === 'small' ? 'size-3' : 'size-3.5'
})

function onClick(event: MouseEvent) {
    if (!props.loading) {
        emit('click', event)
    }
}
</script>

<template>
    <button
        :type="htmlType"
        :data-type="type"
        :disabled="disabled"
        :aria-busy="loading || undefined"
        class="inline-flex min-w-0 cursor-pointer select-none items-center justify-center align-middle font-[inherit] leading-none whitespace-nowrap text-on-accent transition-[color,background-color,border-color,opacity] duration-200 disabled:cursor-not-allowed disabled:opacity-40 aria-busy:cursor-default"
        :class="classes(!filled())"
        @click="onClick"
    >
        <i v-if="loading" class="shrink-0 animate-spin-fast rounded-full border-2 border-current border-r-transparent" :class="spinnerSize" />
        <DooIcon v-else-if="icon" :icon="icon" :stroke-width="2" class="text-[1.15em]" />
        <span v-if="filled()" class="truncate leading-normal"><slot /></span>
    </button>
</template>
