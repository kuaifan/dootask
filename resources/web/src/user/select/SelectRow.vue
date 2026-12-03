<script setup lang="ts">
/**
 * 选择会员的一行：成员 / 群组（右侧勾选圈，单选为圆点，不可取消为锁），来源（部门、项目，右侧箭头进入）
 * 名字里命中搜索词的部分加粗主色
 */
import {computed} from 'vue'
import {Check, ChevronRight, Lock} from 'lucide-vue-next'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import {highlightParts, type Row} from './items'

const {row, keyword, mobile, indent = 0, selected = false, disabled = false, locked = false, single = false, active = false} = defineProps<{
    row: Row
    keyword: string
    mobile: boolean
    /** 部门层级缩进 */
    indent?: number
    selected?: boolean
    disabled?: boolean
    locked?: boolean
    single?: boolean
    /** 键盘移动到这一行 */
    active?: boolean
}>()

const parts = computed(() => highlightParts(row.name, keyword))
const avatarSize = computed(() => mobile ? 40 : 34)
const dimmed = computed(() => row.type !== 'source' && disabled && !selected)
const padding = computed(() => indent ? {paddingLeft: `${(mobile ? 20 : 12) + indent * 16}px`} : undefined)
</script>

<template>
    <div
        class="group/row flex cursor-pointer items-center gap-3 transition-colors duration-100 select-none"
        :class="[
            mobile ? 'min-h-15 px-5' : 'h-13 rounded-[10px] px-3',
            row.type !== 'source' && selected
                ? (mobile ? 'bg-primary-soft' : ['bg-primary-soft hover:bg-primary/20', active && 'bg-primary/20'])
                : dimmed
                    ? 'cursor-not-allowed'
                    : mobile ? 'active:bg-fill-hover' : ['hover:bg-fill-hover active:bg-fill-pressed', active && 'bg-fill-hover'],
        ]"
        :style="padding"
        :data-kb="active || undefined"
    >
        <template v-if="row.type === 'source'">
            <span
                class="flex shrink-0 items-center justify-center text-on-accent"
                :class="mobile ? 'size-10 rounded-[11px] text-[19px]' : 'size-[34px] rounded-[9px] text-[17px]'"
                :style="{background: row.color}"
            >
                <DooIcon :icon="row.icon" />
            </span>
        </template>
        <DialogAvatar v-else-if="row.type === 'group'" :avatar="row.avatar" :group-type="row.groupType" :size="avatarSize" :class="dimmed && 'opacity-40'" />
        <UserAvatar v-else :userid="row.key" :size="avatarSize" :dot="false" :class="dimmed && 'opacity-40'" />
        <div class="min-w-0 flex-1" :class="mobile ? 'py-2.5' : undefined">
            <div class="truncate" :class="[mobile ? 'text-[16px]' : 'text-[14px] font-medium', dimmed && 'opacity-40']">
                <template v-for="(part, index) in parts" :key="index">
                    <mark v-if="index === 1" class="bg-transparent text-primary-text" :class="mobile ? 'font-semibold' : 'font-bold'">{{ part }}</mark>
                    <template v-else>{{ part }}</template>
                </template>
            </div>
            <div v-if="row.sub" class="mt-px truncate text-text-3" :class="mobile ? 'text-[13px]' : 'text-[12px]'">{{ row.sub }}</div>
        </div>
        <template v-if="row.type === 'source'">
            <span v-if="row.badge" class="shrink-0 rounded-full bg-primary-soft font-semibold text-primary-text tabular-nums" :class="mobile ? 'px-[7px] text-[12px] leading-[19px]' : 'px-1.5 text-[11px] leading-[17px]'">{{ row.badge }}</span>
            <DooIcon :icon="ChevronRight" class="text-[16px] text-text-4" />
        </template>
        <span v-else-if="locked" class="flex shrink-0 items-center justify-center text-text-3" :class="mobile ? 'size-[22px] text-[18px]' : 'size-5 text-[16px]'" :title="$L('不可取消')">
            <DooIcon :icon="Lock" />
        </span>
        <span
            v-else-if="!disabled"
            class="flex shrink-0 items-center justify-center rounded-full text-on-accent transition-[background-color,box-shadow] duration-150"
            :class="[
                mobile ? 'size-[22px] text-[13px]' : 'size-5 text-[12px]',
                selected
                    ? (single ? (mobile ? 'shadow-[inset_0_0_0_6.5px_var(--color-primary)]' : 'shadow-[inset_0_0_0_6px_var(--color-primary)]') : 'bg-primary')
                    : ['shadow-[inset_0_0_0_1.5px_var(--color-text-4)]', !mobile && 'group-hover/row:shadow-[inset_0_0_0_1.5px_var(--color-primary)]'],
            ]"
        >
            <DooIcon v-if="selected && !single" :icon="Check" :stroke-width="3.4" class="animate-tick" />
        </span>
    </div>
</template>
