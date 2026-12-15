<script setup lang="ts">
/**
 * 徽标：实底胶囊 + 白字，数字等宽；单独使用是行内元素，包住内容（默认插槽）时贴在内容右上角
 *
 * <DooBadge :count="unread"><DooAvatar :src="avatar" /></DooBadge>
 * <DooBadge :count="12" type="neutral" size="small" />
 *
 * - count 为 0 不显示，超过 max（默认 999）显示 max+；text 直接显示文字；dot 只显示小圆点
 * - type：danger（默认）/ primary / info / neutral；size：default 18 高 / small 16 高
 * - 页面要挪位置直接给组件加 class 定位
 */
import {computed} from 'vue'
import {badgeText, type BadgeType} from './badge'

const {count = 0, max = 999, type = 'danger', size = 'default', ...props} = defineProps<{
    count?: number
    max?: number
    text?: string
    dot?: boolean
    type?: BadgeType
    size?: 'default' | 'small'
}>()

const slots = defineSlots<{
    default?(): unknown
}>()

const label = computed(() => badgeText(count, max, props.text))
const visible = computed(() => props.dot || !!label.value)

const TONE: Record<BadgeType, string> = {
    danger: 'bg-danger',
    primary: 'bg-primary',
    info: 'bg-info',
    neutral: 'bg-text-4',
}

const badgeClass = computed(() => [
    'inline-flex shrink-0 items-center justify-center align-middle font-medium leading-none whitespace-nowrap text-on-accent tabular-nums',
    TONE[type],
    props.dot ? 'size-2 rounded-full' : size === 'small' ? 'h-4 min-w-4 rounded-lg px-1 text-[11px]' : 'h-[18px] min-w-[18px] rounded-[9px] px-[5px] text-[12px]',
    slots.default && 'absolute top-0 right-0 z-1 translate-x-1/2 -translate-y-1/2 shadow-[0_0_0_1.5px_var(--color-surface)]',
])
</script>

<template>
    <span v-if="slots.default" class="relative inline-flex align-middle">
        <slot />
        <span v-if="visible" :class="badgeClass">
            <span v-if="!dot" class="badge-label">{{ label }}</span>
        </span>
    </span>
    <span v-else-if="visible" :class="badgeClass">
        <span v-if="!dot" class="badge-label">{{ label }}</span>
    </span>
</template>

<style scoped>
/* 让外层 flex 按大写字高到基线的范围居中数字。 */
.badge-label {
    text-box-trim: trim-both;
    text-box-edge: cap alphabetic;
}
</style>
