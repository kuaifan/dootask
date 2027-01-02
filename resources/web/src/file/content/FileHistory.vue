<script setup lang="ts">
/**
 * 文件历史版本（编辑器头部的浮层里）：分页表格，第 1 页第 1 条是当前版本
 * - 查看：打开 /single/file/:id?history_id=&history_title=（标题"文件全名 [时间]"；Electron 窗口名 file-:id-:historyId）
 * - 还原：确认后调 file/content/restore，提示结果并 emit restore（外层重新加载内容）
 * - 宽度不超过 480（随窗口缩小），最高为窗口高度减 180
 */
import {computed, onMounted} from 'vue'
import {get} from '@/api/client'
import {usePagedList, type PageData} from '@/api/paged'
import {openWindow} from '@/app/open'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import type {TableColumn} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {formatSize} from '@/utils/size'
import {fileFullName} from '../list'
import type {FileItem} from '../store'

interface HistoryRow {
    id: number
    userid: number
    size: number
    source?: 'user' | 'ai' | 'ai_rollback' | string
    summary?: string | null
    created_at: string
}

const {file, baseVersionId} = defineProps<{
    file: FileItem
    baseVersionId?: number
}>()

const emit = defineEmits<{
    restore: []
}>()

const columns: TableColumn<HistoryRow>[] = [
    {key: 'created_at', title: $L('日期'), width: 168},
    {key: 'userid', title: $L('创建人'), width: 110},
    {key: 'size', title: $L('大小'), width: 90, ellipsis: true, value: row => formatSize(row.size)},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
]

const width = computed(() => Math.min(496, windowState.width - 40))

const {page, pageSize, total, list, loading, emptyText, load, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    const {data} = await get<PageData<HistoryRow>>('file/content/history', {id: file.id, page: pageNo, pagesize})
    return data
})
pageSize.value = 10

function isCurrent(index: number) {
    return page.value === 1 && index === 0
}

function view(row: HistoryRow) {
    const title = `${fileFullName(file)} [${row.created_at}]`
    const query = new URLSearchParams({history_id: String(row.id), history_title: title})
    openWindow(apiUrl(`../single/file/${file.id}?${query}`), {name: `file-${file.id}-${row.id}`, title})
}

async function restore(row: HistoryRow) {
    const id = file.id
    const {msg} = await get('file/content/restore', {id, history_id: row.id, base_version_id: baseVersionId})
    if (file.id === id) {
        emit('restore')
    }
    return msg
}

onMounted(load)
</script>

<template>
    <div :style="{width: `${width}px`}">
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" :max-height="windowState.height - 180" plain>
            <template #cell-userid="{row}">
                <div class="flex min-w-0 items-center gap-1.5">
                    <UserAvatar :userid="row.userid" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.userid" />
                    <span
                        v-if="row.source === 'ai' || row.source === 'ai_rollback'"
                        v-tooltip="row.summary || ''"
                        class="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[11px] leading-none text-primary"
                    >{{ row.source === 'ai_rollback' ? $L('AI撤销') : 'AI' }}</span>
                </div>
            </template>
            <template #cell-action="{row, index}">
                <span v-if="isCurrent(index) && (baseVersionId === undefined || row.id === baseVersionId)">-</span>
                <div v-else class="flex items-center justify-center gap-2 text-[13px]">
                    <span class="cursor-pointer text-primary" @click="view(row)">{{ $L('查看') }}</span>
                    <DooPopover v-if="!isCurrent(index)" confirm :title="$L('你确定文件还原至【(*)】吗？', row.created_at)" placement="left" @confirm="restore(row)">
                        <span class="cursor-pointer text-primary">{{ $L('还原') }}</span>
                    </DooPopover>
                </div>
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
    </div>
</template>
