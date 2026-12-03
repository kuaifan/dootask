<script setup lang="ts">
/**
 * 通知卡片（LayerHost 用）：悬停暂停计时；触屏靠上滑关闭，不显示关闭按钮
 * - 消息通知左边是头像，点卡片关闭并执行 onClick
 */
import {X} from 'lucide-vue-next'
import DooIcon from '../DooIcon.vue'
import {closeToast, pauseToast, resumeToast, type NoticeItem} from '../toast'
import {TOAST_ICON_COLORS, TOAST_ICONS} from './toastIcons'
import {$L} from '@/i18n'

const {item, narrow} = defineProps<{
    item: NoticeItem
    narrow: boolean
}>()

function onClick() {
    if (item.onClick) {
        closeToast(item.id)
        item.onClick()
    }
}
</script>

<template>
    <div
        class="relative flex gap-2.5 bg-surface-overlay py-3.5 pr-10 pl-4 shadow-md touch:pr-4"
        :class="[narrow ? 'rounded-[14px]' : 'rounded-block', item.onClick && 'cursor-pointer']"
        @mouseenter="pauseToast(item.id)"
        @mouseleave="resumeToast(item.id)"
        @click="onClick"
    >
        <component :is="item.avatar" v-if="item.avatar" />
        <DooIcon v-else-if="item.type !== 'message'" :icon="TOAST_ICONS[item.type]" class="mt-px text-[20px]" :class="TOAST_ICON_COLORS[item.type]" />
        <div class="min-w-0 flex-1">
            <div class="text-[15px] leading-5.5 font-semibold text-text" :class="item.avatar && 'truncate'">{{ item.title }}</div>
            <div
                v-if="item.desc"
                class="mt-0.5 text-[13px] leading-5 break-words text-text-2 touch:text-[14px]"
                :class="item.avatar && 'line-clamp-2'"
            >
                {{ item.desc }}
            </div>
        </div>
        <button
            type="button"
            class="absolute top-3 right-3 flex size-6 cursor-pointer items-center justify-center rounded-md text-[16px] text-text-3 hover:bg-fill-hover hover:text-text-2 touch:hidden"
            :aria-label="$L('关闭')"
            @click.stop="closeToast(item.id)"
        >
            <DooIcon :icon="X" :stroke-width="1.5" />
        </button>
    </div>
</template>
