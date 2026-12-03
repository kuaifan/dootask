<script setup lang="ts">
/**
 * 所属部门多选（创建用户、编辑用户、批量导入共用）：最多 10 个，选项按层级缩进，选中显示"上级 - 下级"
 * 选了子部门时自动补上它的所有上级部门
 */
import {$L} from '@/i18n'
import type {ChoiceValue} from '@/ui/choice'
import {withParents} from '@/user/department'
import {MAX_USER_DEPARTMENTS, type TeamDepartmentNode} from './team'

const {departments} = defineProps<{
    departments: TeamDepartmentNode[]
    placeholder?: string
    disabled?: boolean
}>()

const value = defineModel<number[]>({default: () => []})

function update(next: ChoiceValue | ChoiceValue[] | undefined) {
    const ids = Array.isArray(next) ? next.map(Number) : []
    value.value = ids.length > value.value.length ? withParents(ids, departments) : ids
}
</script>

<template>
    <DooSelect
        :model-value="value"
        multiple
        :max="MAX_USER_DEPARTMENTS"
        :placeholder="placeholder ?? $L('留空为默认部门')"
        :disabled="disabled"
        @update:model-value="update"
    >
        <DooOption v-for="item in departments" :key="item.id" :value="item.id" :label="item.label">
            <span :style="{paddingLeft: `${item.depth * 18}px`}">{{ item.name }}</span>
        </DooOption>
    </DooSelect>
</template>
