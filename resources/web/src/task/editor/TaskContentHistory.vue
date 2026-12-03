<script setup lang="ts">
/**
 * 任务描述历史记录（弹窗）：日期、摘要、修改人，分页；除最新一条外可「查看」（单独窗口打开当时的描述）
 */
import {watch} from 'vue'
import {get} from '@/api/client'
import {usePagedList, type PageData} from '@/api/paged'
import {openWindow} from '@/app/open'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import type {TableColumn} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'

interface HistoryRow {
    id: number
    created_at: string
    desc?: string
    userid?: number
}

const {taskId, taskName} = defineProps<{
    taskId: number
    taskName: string
}>()

const open = defineModel<boolean>('open', {default: false})

const columns: TableColumn<HistoryRow>[] = [
    {key: 'created_at', title: $L('日期'), width: 168},
    {key: 'desc', title: $L('描述'), minWidth: 150, ellipsis: true, value: row => row.desc || '-'},
    {key: 'userid', title: $L('创建人'), width: 120},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    const {data} = await get<PageData<HistoryRow>>('project/task/content_history', {task_id: taskId, page: pageNo, pagesize})
    return data
})
pageSize.value = 10

watch(open, value => {
    if (value) {
        void search()
    }
})

function view(row: HistoryRow) {
    const title = `${taskName || `ID: ${taskId}`} [${row.created_at}]`
    const query = new URLSearchParams({history_id: String(row.id), history_title: title})
    openWindow(apiUrl(`../single/task/content/${taskId}?${query}`), {name: `task-content-${taskId}-${row.id}`, title})
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('任务描述历史记录')" :width="700">
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" :max-height="windowState.height - 180" highlight-row stripe>
            <template #cell-userid="{row}">
                <div v-if="row.userid" class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.userid" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.userid" />
                </div>
                <span v-else>-</span>
            </template>
            <template #cell-action="{row, index}">
                <span v-if="index === 0 && page === 1">-</span>
                <span v-else class="cursor-pointer text-[13px] text-primary" @click="view(row)">{{ $L('查看') }}</span>
            </template>
        </DooTable>
        <DooPage
            v-if="total > pageSize"
            class="mt-3 justify-center"
            :current="page"
            :page-size="pageSize"
            :total="total"
            :disabled="loading"
            simple
            @update:current="setPage"
            @update:page-size="setPageSize"
        />
        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
        </template>
    </DooModal>
</template>
