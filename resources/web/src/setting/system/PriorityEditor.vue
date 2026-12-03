<script setup lang="ts">
/**
 * 系统设置 · 任务优先级：名称、级别（越小越高）、默认天数、颜色，单选默认项，至少保留一行
 * 进来时自己取数据；save / reset 由设置页在提交、重置时调用
 */
import {Info, Plus, Trash2} from 'lucide-vue-next'
import {onMounted, ref} from 'vue'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useTaskPriorityStore} from '@/task/priority'
import type {ChoiceValue} from '@/ui/choice'
import {dialog} from '@/ui/dialog'
import {defaultAfterRemove, fetchPriorities, NEW_PRIORITY, type PriorityList, type PriorityRow, savePriorities} from './system-setting'

const rows = ref<PriorityRow[]>([])
const defaultIndex = ref(0)
let backup: PriorityList = {rows: [], defaultIndex: 0}

function apply(list: PriorityList) {
    backup = list
    reset()
}

function reset() {
    rows.value = backup.rows.length > 0 ? backup.rows.map(row => ({...row})) : [{...NEW_PRIORITY}]
    defaultIndex.value = backup.defaultIndex
}

function add() {
    rows.value.push({...NEW_PRIORITY})
}

function remove(index: number) {
    void dialog.confirm({
        title: $L('确认删除'),
        content: $L('确定要删除该优先级吗？'),
        okType: 'danger',
        onOk: () => {
            rows.value.splice(index, 1)
            defaultIndex.value = defaultAfterRemove(defaultIndex.value, index)
        },
    })
}

async function save() {
    const list = await savePriorities({rows: rows.value, defaultIndex: defaultIndex.value})
    useTaskPriorityStore().list = list
    apply({
        rows: list.map(({name, priority, days, color}) => ({name, priority, days, color})),
        defaultIndex: Math.max(0, list.findIndex(item => item.is_default === 1)),
    })
}

onMounted(() => {
    fetchPriorities().then(apply).catch(toastApiError)
})

defineExpose({save, reset})
</script>

<template>
    <div class="max-w-[720px] overflow-x-auto">
        <div class="min-w-[520px] touch:min-w-[610px]">
            <div class="mb-2.5 flex items-center gap-3 text-[13px] text-text-2">
                <div class="w-10 shrink-0">{{ $L('默认') }}</div>
                <div class="min-w-0 flex-1">{{ $L('名称') }}</div>
                <div v-tooltip="$L('数值越小级别越高')" class="flex w-[100px] shrink-0 items-center gap-1 touch:w-[130px]">
                    <DooIcon :icon="Info" class="text-text-3" />{{ $L('级别') }}
                </div>
                <div v-tooltip="$L('任务完成时间')" class="flex w-[100px] shrink-0 items-center gap-1 touch:w-[130px]">
                    <DooIcon :icon="Info" class="text-text-3" />{{ $L('天数') }}
                </div>
                <div class="w-16 shrink-0 touch:w-18">{{ $L('颜色') }}</div>
                <div class="w-8 shrink-0" />
            </div>
            <DooRadioGroup :model-value="defaultIndex" class="w-full" vertical @update:model-value="(value?: ChoiceValue) => defaultIndex = Number(value)">
                <div v-for="(row, index) in rows" :key="index" class="flex items-center gap-3 self-stretch">
                    <div class="w-10 shrink-0"><DooRadio :value="index" :aria-label="$L('默认')" /></div>
                    <DooInput v-model="row.name" class="min-w-0 flex-1" :maxlength="20" :placeholder="$L('请输入名称')" />
                    <DooInputNumber v-model="row.priority" class="w-[100px] shrink-0 touch:w-[130px]" :min="1" :precision="0" />
                    <DooInputNumber v-model="row.days" class="w-[100px] shrink-0 touch:w-[130px]" :min="0" :precision="0" />
                    <div class="w-16 shrink-0 touch:w-18"><DooColorPicker v-model="row.color" swatch-only /></div>
                    <DooButton
                        v-tooltip="rows.length > 1 ? $L('删除') : $L('至少保留一项')"
                        class="shrink-0"
                        type="text"
                        :icon="Trash2"
                        :aria-label="$L('删除')"
                        :disabled="rows.length <= 1"
                        @click="remove(index)"
                    />
                </div>
            </DooRadioGroup>
        </div>
        <DooButton class="mt-4" :icon="Plus" @click="add">{{ $L('添加优先级') }}</DooButton>
    </div>
</template>
