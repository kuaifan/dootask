<script setup lang="ts">
/**
 * 标签：浅色底 + 同色文字，不加描边；里面可放 DooIcon（与文字间距 3）
 *
 * <DooTag type="success">{{ $L('已完成') }}</DooTag>
 * <DooTag :color="project.color" size="small">{{ project.name }}</DooTag>
 *
 * - type：default 灰 / primary / success / warning / danger / info；color 传自定义色值（浅底与文字色由它混出来，优先于 type）
 * - size：default 22 高 / small 18 高，行高与高度一致（文字才垂直居中）；绑了 click 时鼠标为手形
 */
import {computed, useAttrs} from 'vue'

type TagType = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'

const {type = 'default', size = 'default', ...props} = defineProps<{
    type?: TagType
    color?: string
    size?: 'default' | 'small'
}>()

defineSlots<{
    default?(): unknown
}>()

const attrs = useAttrs()

const TONE: Record<TagType, string> = {
    default: 'bg-fill text-text-2',
    primary: 'bg-primary-soft text-primary-text',
    success: 'bg-success-soft text-success-text',
    warning: 'bg-warning-soft text-warning-text',
    danger: 'bg-danger-soft text-danger-text',
    info: 'bg-info-soft text-info-text',
}

const tagClass = computed(() => [
    'inline-flex max-w-full shrink-0 items-center gap-[3px] overflow-hidden rounded-[4px] align-middle whitespace-nowrap [&_svg]:shrink-0',
    size === 'small' ? 'h-[18px] px-1 text-[11px] leading-[18px] [&_svg]:text-[12px]' : 'h-[22px] px-1.5 text-[12px] leading-[22px] [&_svg]:text-[13px]',
    props.color
        ? 'bg-[color-mix(in_srgb,var(--tag-color)_15%,transparent)] text-[color-mix(in_srgb,var(--tag-color)_75%,var(--color-text))]'
        : TONE[type],
    attrs.onClick && 'cursor-pointer',
])
</script>

<template>
    <span :class="tagClass" :style="color && {'--tag-color': color}"><slot /></span>
</template>
