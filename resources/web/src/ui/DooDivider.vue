<script setup lang="ts">
/**
 * 分隔线：上下各留 24；有默认插槽时是分段标题，文字在左（过长省略），线向右铺满
 *
 * <DooDivider />
 * <DooDivider>{{ $L('高级设置') }}</DooDivider>
 */
const slots = defineSlots<{
    default?(): unknown
}>()
</script>

<template>
    <div
        v-if="slots.default"
        role="separator"
        class="my-6 flex items-center gap-3 text-[15px] leading-[22px] font-medium text-text after:h-px after:flex-1 after:bg-separator"
    >
        <span class="max-w-[80%] shrink-0 truncate"><slot /></span>
    </div>
    <div v-else role="separator" class="my-6 h-px bg-separator" />
</template>
