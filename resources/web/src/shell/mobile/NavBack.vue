<script setup lang="ts">
/**
 * 窄屏标题栏的返回键（规格见 nav.ts）：52px 宽、撑满标题栏高度，图标 26px 灰色；默认插槽放图标旁的附加内容（如会话页的其他会话未读数）
 * - 不做定位元素：iOS WebKit 推入动画中，排在单独成层的滚动区之后的定位元素会被另提一层、动画结束前不绘制（返回键滑动中空白）；
 *   插槽里要绝对定位时由使用方给返回键加定位（如会话页的 absolute!）
 *
 * <NavBack @click="back" />
 */
import {ChevronLeft} from 'lucide-vue-next'
import {$L} from '@/i18n'
</script>

<template>
    <button
        type="button"
        class="flex h-full w-[52px] shrink-0 cursor-pointer items-center justify-center pr-1.5 text-[26px] text-text-2"
        :aria-label="$L('返回')"
    >
        <DooIcon :icon="ChevronLeft" />
        <slot />
    </button>
</template>
