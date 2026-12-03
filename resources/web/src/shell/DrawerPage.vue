<script setup lang="ts">
/**
 * 抽屉里的列表页：标题（加载中带转圈）+ 筛选行 + 表格和分页（表格占满剩余高度、内部滚动）
 * 筛选项用 DrawerSearchItem（标签在左），搜索按钮用 DooSearchButton
 *
 * <DrawerPage :title="$L('所有项目')" :loading="loading">
 *     <template #search><DrawerSearchItem :label="$L('项目名')">...</DrawerSearchItem>...</template>
 *     <DooTable ... /><DooPage ... />
 * </DrawerPage>
 */
defineProps<{
    title: string
    loading?: boolean
}>()

defineSlots<{
    search?(): unknown
    default?(): unknown
}>()
</script>

<template>
    <div class="absolute inset-0 flex flex-col p-5">
        <div class="mb-6 flex items-center text-[20px] leading-none font-medium text-text">
            {{ title }}
            <DooSpin v-if="loading" class="mt-0.5 ml-1 *:text-[14px]" />
        </div>
        <div v-if="$slots.search" class="mb-3 flex flex-wrap items-center gap-x-[18px]">
            <slot name="search" />
        </div>
        <!-- 第一个子元素是表格：撑满剩余高度，内部滚动区跟着撑满；最后一个是分页：居中 -->
        <div class="flex min-h-0 flex-1 flex-col *:first:flex *:first:min-h-0 *:first:flex-1 *:first:flex-col *:first:*:first:min-h-0 *:first:*:first:flex-1 *:last:mt-5 *:last:shrink-0 *:last:justify-center">
            <slot />
        </div>
    </div>
</template>
