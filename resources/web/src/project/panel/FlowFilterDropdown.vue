<script setup lang="ts">
/**
 * 任务筛选气泡：头部已选数量和清空，分组（状态、标签、负责人）可单独清除，负责人多时可搜索
 * 桌面端悬停打开，触屏点击打开（DooPopover 自动处理）
 */
import {ref} from 'vue'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import {flowFilterCount, searchGroup, selectedForGroup, type FilterGroup, type FilterItem, type FlowFilter, type FlowFilterKey} from '../flow-filter'

const {groups, selected} = defineProps<{
    groups: FilterGroup[]
    selected: FlowFilter
}>()

const emit = defineEmits<{
    change: [key: FlowFilterKey, item: FilterItem, checked: boolean]
    clear: [key?: FlowFilterKey]
}>()

defineSlots<{
    default?(): unknown
}>()

const open = defineModel<boolean>('open', {default: false})
const keyword = ref('')

function isSelected(key: FlowFilterKey, value: number | string): boolean {
    return selectedForGroup(selected, key).includes(value)
}
</script>

<template>
    <DooPopover v-model:open="open" trigger="hover" placement="bottom-end">
        <slot />
        <template #content>
            <div class="flex max-h-[min(440px,calc(100dvh-120px))] max-w-[min(320px,calc(100vw-24px))] min-w-[180px] flex-col">
                <div class="flex shrink-0 items-center justify-between border-b border-separator px-4 pt-2.5 pb-2">
                    <span class="font-medium text-text">{{ flowFilterCount(selected) > 0 ? $L('已选(*)项', flowFilterCount(selected)) : $L('未筛选') }}</span>
                    <span
                        :class="flowFilterCount(selected) > 0 ? 'cursor-pointer text-primary' : 'cursor-not-allowed text-text-4'"
                        @click="flowFilterCount(selected) > 0 && emit('clear')"
                    >{{ $L('清空') }}</span>
                </div>
                <div class="flex-1 overflow-y-auto pb-1.5">
                    <div v-for="group in groups" :key="group.key" class="[&+&]:mt-1.5 [&+&]:border-t [&+&]:border-separator">
                        <div class="flex items-center justify-between px-4 pt-2.5 pb-1 text-[12px] text-text-3">
                            <span>{{ group.title }}<template v-if="selectedForGroup(selected, group.key).length > 0"> · {{ selectedForGroup(selected, group.key).length }}</template></span>
                            <span v-if="selectedForGroup(selected, group.key).length > 0" class="cursor-pointer hover:text-primary" @click="emit('clear', group.key)">{{ $L('清除') }}</span>
                        </div>
                        <div v-if="group.searchable" class="px-4 py-1">
                            <DooInput v-model="keyword" size="small" clearable :placeholder="$L('搜索成员')" />
                        </div>
                        <div v-for="(section, index) in searchGroup(group, keyword)" :key="index">
                            <div v-if="section.title" class="px-4 pt-1.5 pb-0.5 text-[12px] text-text-3">{{ section.title }}</div>
                            <div
                                v-for="item in section.items"
                                :key="item.value"
                                class="flex cursor-pointer items-center gap-2 px-4 py-1.5 text-text-2 select-none hover:bg-fill-hover"
                                @click="emit('change', group.key, item, !isSelected(group.key, item.value))"
                            >
                                <DooCheckbox :model-value="isSelected(group.key, item.value)" class="pointer-events-none" />
                                <span v-if="item.dot" class="size-2.5 shrink-0 rounded-full bg-(--dot)" :style="{'--dot': item.dot}" />
                                <UserAvatar v-else-if="item.userid" :userid="item.userid" :size="20" />
                                <span
                                    class="min-w-0 flex-1 truncate"
                                    :class="item.tone && 'text-(--tone)'"
                                    :style="item.tone ? {'--tone': item.tone} : undefined"
                                >{{ item.label }}</span>
                                <span class="ml-2 shrink-0 text-[12px] text-text-3">{{ item.count }}</span>
                            </div>
                        </div>
                        <div v-if="group.searchable && searchGroup(group, keyword).length === 0" class="px-4 py-1.5 text-[12px] text-text-4">{{ $L('无匹配成员') }}</div>
                    </div>
                </div>
            </div>
        </template>
    </DooPopover>
</template>
