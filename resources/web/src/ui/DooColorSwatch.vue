<script setup lang="ts">
/**
 * 颜色色块：占 1em 方框（与图标对齐），色块圆角方形，checked 时内嵌对勾
 *
 * <DooColorSwatch :color="item.color"/>
 */
import {Check} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'

defineProps<{
    color: string
    checked?: boolean
}>()
</script>

<template>
    <span class="relative inline-block size-[1em] shrink-0 align-[-0.125em]" :style="{color}">
        <span class="absolute inset-[0.135em] rounded-[0.12em] bg-current" />
        <DooIcon v-if="checked" :icon="Check" :stroke-width="3" class="absolute top-[22%] left-[22%] size-[56%]! text-on-accent" />
    </span>
</template>
