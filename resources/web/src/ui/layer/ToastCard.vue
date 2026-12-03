<script setup lang="ts">
/**
 * 轻提示卡片（LayerHost 用）：重复提示时换 key 重放弹一下的动画
 */
import DooIcon from '../DooIcon.vue'
import {closeToast, type ToastItem} from '../toast'
import {TOAST_ICON_COLORS, TOAST_ICONS} from './toastIcons'

const {item} = defineProps<{
    item: ToastItem
}>()

function onAction() {
    closeToast(item.id)
    item.action!.onClick()
}
</script>

<template>
    <div
        :key="item.bump"
        class="flex items-center gap-2 rounded-block bg-surface-overlay px-4 py-2.5 text-[14px] leading-5 text-text shadow-md touch:py-3 touch:text-[15px]"
        :class="item.bump > 0 && 'animate-bump'"
    >
        <DooIcon :icon="TOAST_ICONS[item.type]" class="text-[18px]" :class="TOAST_ICON_COLORS[item.type]" />
        <span class="line-clamp-2 break-words">{{ item.text }}</span>
        <button v-if="item.action" type="button" class="ml-1 shrink-0 cursor-pointer border-l border-separator pl-3 font-medium whitespace-nowrap text-primary-text touch:active:opacity-60" @click="onAction">
            {{ item.action.label }}
        </button>
    </div>
</template>
