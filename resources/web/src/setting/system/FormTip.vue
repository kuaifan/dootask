<script setup lang="ts">
/**
 * 系统设置表单项下方的说明文字；items 传一组时显示为圆点列表（title 为列表标题，后面自动加冒号）
 */
defineProps<{
    title?: string
    items?: string[]
}>()
</script>

<template>
    <div class="mt-1.5 text-[12px] leading-normal text-text-3">
        <slot />
        <template v-if="items">
            <p v-if="title">{{ title }}：</p>
            <ul class="list-disc pl-4">
                <li v-for="item in items" :key="item">{{ item }}</li>
            </ul>
        </template>
    </div>
</template>
