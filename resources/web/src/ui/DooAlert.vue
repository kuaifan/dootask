<script setup lang="ts">
/**
 * 提示条：type 为 info / success / warning / danger，浅色底、无描边；show-icon 在左侧显示对应图标
 * 默认插槽是主要文字，#desc 放补充说明（有说明时主要文字加粗、整体留白加大）
 * closable 显示关闭按钮，点了发 close，显隐由使用方控制
 *
 * <DooAlert type="warning" show-icon>{{ $L('仅管理员可修改') }}</DooAlert>
 */
import {CircleAlert, CircleCheck, CircleX, Info, X} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import {$L} from '@/i18n'

type AlertType = 'info' | 'success' | 'warning' | 'danger'

const {type = 'info'} = defineProps<{
    type?: AlertType
    showIcon?: boolean
    closable?: boolean
}>()

defineEmits<{
    close: []
}>()

const slots = defineSlots<{
    default?(): unknown
    desc?(): unknown
}>()

const ICONS = {info: Info, success: CircleCheck, warning: CircleAlert, danger: CircleX}

const TONE: Record<AlertType, string> = {
    info: 'bg-info-soft [--alert-icon:var(--color-info)]',
    success: 'bg-success-soft [--alert-icon:var(--color-success)]',
    warning: 'bg-warning-soft [--alert-icon:var(--color-warning)]',
    danger: 'bg-danger-soft [--alert-icon:var(--color-danger)]',
}
</script>

<template>
    <div
        :role="type === 'danger' || type === 'warning' ? 'alert' : 'status'"
        class="flex gap-2 rounded-(--radius-block) text-[14px] leading-5 text-text touch:text-[15px] touch:leading-[22px]"
        :class="[TONE[type], slots.desc ? 'p-3.5 touch:p-4' : 'px-3.5 py-2.5 touch:px-4 touch:py-3']"
    >
        <DooIcon
            v-if="showIcon"
            :icon="ICONS[type]"
            class="mt-0.5 shrink-0 text-(--alert-icon)"
            :class="slots.desc ? 'text-[20px]' : 'text-[16px] touch:text-[18px]'"
        />
        <div class="min-w-0 flex-1">
            <div :class="slots.desc && 'font-semibold'"><slot /></div>
            <div v-if="slots.desc" class="mt-1 text-[13px] text-text-2 touch:text-[14px]"><slot name="desc" /></div>
        </div>
        <button
            v-if="closable"
            type="button"
            class="-mr-1 flex size-5 shrink-0 touch:-my-1.5 touch:-mr-2 touch:size-8 touch:text-[16px] cursor-pointer items-center justify-center rounded-(--control-radius-sm) text-[14px] text-text-3 transition-colors hover:bg-fill-hover hover:text-text-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
            :aria-label="$L('关闭')"
            @click="$emit('close')"
        >
            <DooIcon :icon="X" />
        </button>
    </div>
</template>
