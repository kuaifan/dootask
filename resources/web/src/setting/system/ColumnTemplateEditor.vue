<script setup lang="ts">
/**
 * 系统设置 · 项目模板：新建项目时可选的列表模板（名称 + 一组列表名），至少保留一行
 * 进来时自己取数据；save / reset 由设置页在提交、重置时调用
 */
import {Plus, Trash2} from 'lucide-vue-next'
import {onMounted, ref} from 'vue'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useProjectTemplateStore} from '@/project/templates'
import {dialog} from '@/ui/dialog'
import {type ColumnTemplateRow, fetchColumnTemplates, saveColumnTemplates} from './system-setting'

const rows = ref<ColumnTemplateRow[]>([])
let backup: ColumnTemplateRow[] = []

function apply(list: ColumnTemplateRow[]) {
    backup = list.map(item => ({...item, columns: [...item.columns]}))
    reset()
}

function reset() {
    rows.value = backup.length > 0 ? backup.map(item => ({...item, columns: [...item.columns]})) : [{name: '', columns: []}]
}

function add() {
    rows.value.push({name: '', columns: []})
}

function remove(index: number) {
    void dialog.confirm({
        title: $L('确认删除'),
        content: $L('确定要删除该模板吗？'),
        okType: 'danger',
        onOk: () => {
            rows.value.splice(index, 1)
        },
    })
}

async function save() {
    const list = await saveColumnTemplates(rows.value)
    useProjectTemplateStore().columnTemplates = list
    apply(list)
}

onMounted(() => {
    fetchColumnTemplates().then(apply).catch(toastApiError)
})

defineExpose({save, reset})
</script>

<template>
    <div class="max-w-[800px]">
        <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,5fr)_32px] items-start gap-x-3 gap-y-3">
            <div class="text-[13px] text-text-2">{{ $L('名称') }}</div>
            <div class="text-[13px] text-text-2">{{ $L('项目模板') }}</div>
            <div />
            <template v-for="(row, index) in rows" :key="index">
                <DooInput v-model="row.name" :maxlength="20" :placeholder="$L('请输入名称')" />
                <DooTagInput v-model="row.columns" :cut="[',', '，']" />
                <DooButton
                    v-tooltip="rows.length > 1 ? $L('删除') : $L('至少保留一项')"
                    type="text"
                    :icon="Trash2"
                    :aria-label="$L('删除')"
                    :disabled="rows.length <= 1"
                    @click="remove(index)"
                />
            </template>
        </div>
        <DooButton class="mt-4" :icon="Plus" @click="add">{{ $L('添加模板') }}</DooButton>
    </div>
</template>
