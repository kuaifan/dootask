<script setup lang="ts">
/**
 * 设置分组框：圆角边框，标题徽标压在边框上方并在滚动时吸顶；悬停时边框带阴影
 */
defineProps<{
    title: string
}>()

defineSlots<{
    default?(): unknown
}>()
</script>

<template>
    <div class="relative mt-2 mb-4 px-6 pb-1 before:pointer-events-none before:absolute before:inset-x-0 before:top-[17px] before:bottom-0 before:rounded-lg before:border before:border-border before:transition-shadow before:duration-300 hover:before:shadow-md">
        <h3 class="sticky top-0 left-6 z-9 box-content inline-block rounded border border-border bg-surface px-2.5 text-[15px] leading-8 font-medium">{{ title }}</h3>
        <div class="mt-6 overflow-auto">
            <slot />
        </div>
    </div>
</template>
