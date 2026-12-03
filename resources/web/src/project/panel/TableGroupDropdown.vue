<script setup lang="ts">
/**
 * 表格显示哪些分组：悬停展开，勾选框 + 分组名 + 任务数，至少保留一个；勾上的分组自动展开
 */
import {computed, inject} from 'vue'
import {$L} from '@/i18n'
import type {DropdownOption} from '@/ui/dropdown'
import {useProjectParameterStore} from '../parameters'
import {PROJECT_PANEL} from './context'
import {normalizeTableGroups, TABLE_GROUPS, tableGroupTasks, toggleTableGroup, type TableGroupKey} from './table-groups'
import {useTableGroupInput} from './table-input'

const open = defineModel<boolean>('open', {default: false})

const panel = inject(PROJECT_PANEL)!
const parameters = useProjectParameterStore()
const input = useTableGroupInput()

const selected = computed(() => normalizeTableGroups(panel.parameter.value.tableGroups))

const items = computed<DropdownOption[]>(() => TABLE_GROUPS.map(group => ({
    label: $L(group.title),
    command: group.key,
    disabled: selected.value.length === 1 && selected.value.includes(group.key),
    // 数量只在展开时算
    hint: open.value ? String(tableGroupTasks(group, input.value).length) : '',
})))

function onCommand(key: TableGroupKey) {
    const visible = !selected.value.includes(key)
    const next = toggleTableGroup(selected.value, key, visible)
    if (!next) {
        return
    }
    const group = TABLE_GROUPS.find(item => item.key === key)!
    parameters.set(panel.project.value.id, visible ? {tableGroups: next, [group.expandKey]: true} : {tableGroups: next})
}
</script>

<template>
    <DooDropdown v-model:open="open" trigger="hover" placement="bottom-start" :items="items" :hide-on-select="false" @command="command => onCommand(command as TableGroupKey)">
        <slot />
        <template #item="{item}">
            <DooCheckbox class="pointer-events-none" :model-value="selected.includes(item.command as TableGroupKey)" :disabled="item.disabled" />
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <span v-if="item.hint" class="text-[12px] text-text-3">{{ item.hint }}</span>
        </template>
    </DooDropdown>
</template>
