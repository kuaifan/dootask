<script setup lang="ts">
/**
 * 「我的项目 / 负责人视角」分段切换，各带项目数（mobile：移动端项目列表样式）
 */
import type {OwnerTab, OwnerTabItem} from './owner-tabs'

const {tabs, mobile = false} = defineProps<{
    tabs: OwnerTabItem[]
    mobile?: boolean
}>()

const tab = defineModel<OwnerTab>({required: true})
</script>

<template>
    <div class="flex items-center rounded-[12px] p-[3px]" :class="mobile ? 'mx-4 mt-3 bg-fill-button' : 'mt-2 w-full bg-fill-pressed'">
        <button
            v-for="item in tabs"
            :key="item.type"
            type="button"
            class="flex h-[30px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[9px]"
            :class="[
                mobile ? 'px-3' : 'px-2.5',
                tab === item.type ? ['bg-surface-raised font-medium text-text', !mobile && 'shadow-sm'] : 'text-text-3',
            ]"
            :title="item.label"
            @click="tab = item.type"
        >
            <span class="truncate">{{ item.label }}</span>
            <DooBadge size="small" :count="item.count" />
        </button>
    </div>
</template>
