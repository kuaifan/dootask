<script setup lang="ts">
/**
 * 任务详情页自定义字段区（与 TaskDetail 的两列 Grid 对齐）
 * - 已填值、必填或通过底部「+ 添加」菜单选中的字段直接展示
 * - 文档流无底色展示 + 点击原地编辑（与优先级 / 截止时间 / 负责人一致）
 */
import {computed, watch} from 'vue'
import {isFieldValueEmpty, taskFieldValue} from '@/project/fields/format'
import {resolveFieldIcon} from '@/project/fields/icons'
import {useProjectFieldStore} from '@/project/fields/store'
import type {Task} from '../types'
import TaskCustomFieldItem from './TaskCustomFieldItem.vue'

const {task, readonly = false, revealedIds} = defineProps<{
    task: Task
    readonly?: boolean
    /** 通过底部「+ 添加」菜单主动显露的自定义字段 ID */
    revealedIds?: ReadonlySet<number>
}>()

const fieldStore = useProjectFieldStore()
const itemRefs = new Map<number, InstanceType<typeof TaskCustomFieldItem>>()

const fields = computed(() => fieldStore.fieldsOf(task.project_id).filter(item => item.enabled))

watch(() => task.project_id, projectId => {
    if (projectId > 0 && !task.parent_id) {
        fieldStore.load(projectId).catch(() => {})
    }
}, {immediate: true})

const visibleFields = computed(() => fields.value.filter(field => {
    const val = taskFieldValue(task, field.id)
    return field.is_required || !isFieldValueEmpty(field, val) || !!revealedIds?.has(field.id)
}))

function bindItemRef(fieldId: number, el: unknown) {
    if (el) {
        itemRefs.set(fieldId, el as InstanceType<typeof TaskCustomFieldItem>)
    } else {
        itemRefs.delete(fieldId)
    }
}

function openField(fieldId: number) {
    itemRefs.get(fieldId)?.open()
}

defineExpose({openField})

const labelClass = 'flex h-8 leading-8 items-center gap-1 whitespace-nowrap text-text-4 [&_svg]:text-[15px]'
const contentClass = 'ml-3 flex min-h-8 min-w-0 items-start leading-6'
</script>

<template>
    <template v-if="visibleFields.length > 0 && !task.parent_id">
        <template v-for="field in visibleFields" :key="field.id">
            <div :class="labelClass" :title="field.description || field.name">
                <DooIcon :icon="resolveFieldIcon(field)" />
                <span class="max-w-[140px] truncate">{{ field.name }}</span>
                <span v-if="field.is_required" class="text-danger">*</span>
            </div>
            <div :class="contentClass">
                <TaskCustomFieldItem :ref="el => bindItemRef(field.id, el)" :task :field :readonly />
            </div>
        </template>
    </template>
</template>
