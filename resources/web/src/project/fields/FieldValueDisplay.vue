<script setup lang="ts">
/**
 * 自定义字段只读展示（用于看板卡片、表格单元格、移动预览、只读详情）
 */
import {computed} from 'vue'
import {Check, ExternalLink} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {tagStyle} from '@/task/tag-colors'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {formatNumberValue, isFieldValueEmpty, resolveFieldOptions} from './format'
import type {ProjectField} from './types'

const {field, value, compact = false, placeholder = ''} = defineProps<{
    field: ProjectField
    value: unknown
    /** 紧凑模式（看板卡片 / 表格单元格） */
    compact?: boolean
    /** 为空时的占位文案 */
    placeholder?: string
}>()

const empty = computed(() => isFieldValueEmpty(field, value))
const options = computed(() => resolveFieldOptions(field, value))
const userIds = computed(() => {
    if (field.type !== 'user' || !value) {
        return []
    }
    return (Array.isArray(value) ? value : [value]).map(Number).filter(id => id > 0)
})
const numberText = computed(() => formatNumberValue(field, value))
</script>

<template>
    <span v-if="empty" class="text-text-4">{{ placeholder }}</span>
    <span v-else-if="field.type === 'select' || field.type === 'multi_select'" class="inline-flex min-w-0 flex-wrap items-center gap-1">
        <span
            v-for="(opt, idx) in options"
            :key="opt.id"
            class="inline-flex max-w-full items-center truncate rounded px-1.5 leading-5 font-medium"
            :class="compact ? 'text-[11px]' : 'text-[12px]'"
            :style="opt.color ? tagStyle(opt.color, 0) : undefined"
            :data-index="idx"
        >
            <span class="truncate" :class="!opt.color && 'rounded bg-fill px-1 text-text-2'">{{ opt.label }}</span>
        </span>
    </span>
    <span v-else-if="field.type === 'number'" class="truncate text-text" :title="numberText">{{ numberText }}</span>
    <span v-else-if="field.type === 'date'" class="truncate text-text" :title="String(value)">{{ value }}</span>
    <span v-else-if="field.type === 'checkbox'" class="inline-flex items-center gap-1" :class="value === true ? 'text-primary' : 'text-text-3'">
        <DooIcon v-if="value === true" :icon="Check" class="text-[14px]" />
        <span>{{ value === true ? $L('是') : $L('否') }}</span>
    </span>
    <a
        v-else-if="field.type === 'url'"
        :href="String(value)"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex max-w-full items-center gap-1 text-info hover:underline"
        :title="String(value)"
        @click.stop
    >
        <span class="truncate">{{ value }}</span>
        <DooIcon :icon="ExternalLink" class="shrink-0 text-[12px]" />
    </a>
    <span v-else-if="field.type === 'user'" class="inline-flex min-w-0 flex-wrap items-center gap-1.5">
        <span v-for="uid in userIds.slice(0, compact ? 3 : 20)" :key="uid" class="inline-flex items-center gap-1">
            <UserAvatar :userid="uid" :size="compact ? 18 : 22" :dot="false" />
            <UserName v-if="!compact || userIds.length === 1" :userid="uid" class="max-w-[90px] truncate text-text" />
        </span>
        <span v-if="compact && userIds.length > 3" class="text-[11px] text-text-3">+{{ userIds.length - 3 }}</span>
    </span>
    <span
        v-else
        class="min-w-0 text-text"
        :class="compact ? 'truncate' : 'break-all whitespace-pre-wrap'"
        :title="String(value)"
    >{{ value }}</span>
</template>
