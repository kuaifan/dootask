<script setup lang="ts">
/**
 * 所属部门多选（创建用户、编辑用户、批量导入共用）：最多 10 个，选项按层级缩进，选中显示"上级 - 下级"
 * 所选即所得；若选了子部门但未选上级部门，底部出现轻量提示支持一键补齐
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import type {ChoiceValue} from '@/ui/choice'
import {missingParents, withParents} from '@/user/department'
import {MAX_USER_DEPARTMENTS, type TeamDepartmentNode} from './team'

const {departments, lockedIds = []} = defineProps<{
    departments: TeamDepartmentNode[]
    placeholder?: string
    disabled?: boolean
    /** 锁定不可移除的部门 ID（如当前成员担任负责人/管理员的部门） */
    lockedIds?: number[]
}>()

const value = defineModel<number[]>({default: () => []})
const lockedSet = computed(() => new Set(lockedIds))
const missing = computed(() => missingParents(value.value, departments))

function update(next: ChoiceValue | ChoiceValue[] | undefined) {
    value.value = Array.isArray(next) ? next.map(Number) : []
}

function fillParents() {
    value.value = withParents(value.value, departments)
}
</script>

<template>
    <div class="w-full">
        <DooSelect
            :model-value="value"
            multiple
            :max="MAX_USER_DEPARTMENTS"
            :placeholder="placeholder ?? $L('留空为默认部门')"
            :disabled="disabled"
            @update:model-value="update"
        >
            <DooOption
                v-for="item in departments"
                :key="item.id"
                :value="item.id"
                :label="item.label"
                :disabled="lockedSet.has(item.id)"
            >
                <span :style="{paddingLeft: `${item.depth * 18}px`}">{{ item.name }}</span>
            </DooOption>
        </DooSelect>
        <div v-if="!disabled && missing.length > 0" class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-5 text-text-3">
            <span>{{ $L('未选择上级部门：(*)', missing.map(item => item.name).join('、')) }}</span>
            <button type="button" class="cursor-pointer text-primary hover:underline" @click="fillParents">
                {{ $L('一键补齐') }}
            </button>
        </div>
    </div>
</template>
