<script setup lang="ts">
/**
 * 移动端导航栏右侧的圆角方形按钮（放在 NavBar 的 #right 里）；active 时图标用主色（如有进行中的任务）
 * - 底色默认 fill-button，页面可用 --mobile-header-btn-bg 覆盖
 *
 * <NavBarButton :icon="Plus" @click="add" />
 * <NavBarButton active><DooSpin /></NavBarButton>
 */
import type {Component} from 'vue'

const {icon, active = false} = defineProps<{
    icon?: Component
    active?: boolean
}>()

defineSlots<{
    default?: () => unknown
}>()
</script>

<template>
    <button
        type="button"
        class="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-(--mobile-header-btn-bg,var(--color-fill-button)) text-[18px]"
        :class="active ? 'text-primary' : 'text-text-2'"
    >
        <slot><DooIcon v-if="icon" :icon="icon" /></slot>
    </button>
</template>
