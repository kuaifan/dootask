<script setup lang="ts">
/**
 * 最近打开（应用中心 / 用户菜单抽屉）：按类型筛选，分页表格；名称点开对应内容，可删除记录（要确认）
 * - 类型：任务、文件库文件、任务文件、聊天文件；文件都在内置窗口打开查看页
 */
import {onMounted, ref, watch} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {usePagedList} from '@/api/paged'
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {runCommand} from '@/shell/commands'
import type {TableColumn} from '@/ui/table'
import {formatSize} from '@/utils/size'

type RecentType = 'task' | 'file' | 'task_file' | 'message_file'

interface Recent {
    record_id: number
    type: RecentType
    id: number
    name: string
    browsed_at: string
    size?: number
    project_name?: string
    complete_at?: string | null
    flow_item_name?: string
    task_name?: string
    dialog_name?: string
}

interface RecentData {
    list: Recent[]
    page: number
    total: number
}

const type = ref<RecentType | ''>('')

const TYPES: {type: RecentType, name: string, tag: {type?: 'success' | 'warning' | 'primary', color?: string}}[] = [
    {type: 'task', name: '任务', tag: {type: 'success'}},
    {type: 'file', name: '文件库', tag: {type: 'warning'}},
    {type: 'task_file', name: '任务文件', tag: {type: 'primary'}},
    {type: 'message_file', name: '聊天文件', tag: {color: 'var(--color-dashboard-purple)'}},
]
const TYPE_INFO = Object.fromEntries(TYPES.map(item => [item.type, item])) as Record<RecentType, typeof TYPES[number]>

/** 打开文件查看页用的路径前缀、窗口名前缀 */
const FILE_PAGES: Record<Exclude<RecentType, 'task'>, {path: string, name: string}> = {
    file: {path: 'single/file', name: 'file'},
    task_file: {path: 'single/file/task', name: 'file-task'},
    message_file: {path: 'single/file/msg', name: 'file-msg'},
}

const columns: TableColumn<Recent>[] = [
    {key: 'type', title: $L('类型'), width: 120},
    {key: 'name', title: $L('名称'), minWidth: 200, ellipsis: true},
    {key: 'source', title: $L('来源'), minWidth: 200, ellipsis: true},
    {key: 'browsed_at', title: $L('最近访问时间'), width: 168},
    {key: 'action', title: $L('操作'), width: 80, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    const {data} = await get<RecentData>('users/recent/browse', {page: pageNo, page_size: pagesize, type: type.value || undefined})
    return {current_page: data.page, total: data.total, data: data.list}
}, () => $L('暂无打开记录'))

watch(type, () => void search())

function source(row: Recent): string {
    switch (row.type) {
        case 'task': {
            const status = row.flow_item_name || (row.complete_at ? $L('已完成') : $L('进行中'))
            return row.project_name ? `${$L('项目: (*)', row.project_name)} | ${status}` : status
        }
        case 'file':
            return $L('文件库')
        case 'task_file': {
            const parts = [
                row.project_name && $L('项目: (*)', row.project_name),
                row.task_name && $L('任务: (*)', row.task_name),
            ].filter(Boolean)
            return parts.length > 0 ? parts.join(' | ') : $L('任务文件')
        }
        case 'message_file':
            return row.dialog_name ? $L('聊天: (*)', row.dialog_name) : $L('聊天文件')
        default:
            return $L('未知')
    }
}

function open(row: Recent) {
    if (row.type === 'task') {
        runCommand('task.open', row.id)
        return
    }
    const page = FILE_PAGES[row.type]
    openWindow(apiUrl(`../${page.path}/${row.id}`), {name: `${page.name}-${row.id}`, title: `${row.name} (${formatSize(row.size ?? 0)})`})
}

function removeTitle(row: Recent): string {
    return $L('确定要删除记录"(*)"吗？', row.name || $L('未命名'))
}

/** 删的是当前页最后一条时退回上一页 */
async function remove(row: Recent) {
    try {
        await post('users/recent/delete', {id: row.record_id})
    } catch (error) {
        alertApiError(error)
        return
    }
    if (list.value.length === 1 && page.value > 1) {
        void setPage(page.value - 1)
    } else {
        void load()
    }
}

onMounted(load)
</script>

<template>
    <DrawerPage :title="$L('最近打开')" :loading="loading">
        <template #search>
            <DrawerSearchItem :label="$L('类型')" fit>
                <DooSelect v-model="type">
                    <DooOption value="">{{ $L('全部类型') }}</DooOption>
                    <DooOption v-for="item in TYPES" :key="item.type" :value="item.type">{{ $L(item.name) }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="!!type" placement="right" @search="search" @refresh="load" @cancel-filter="type = ''" />
        </template>
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
            <template #cell-type="{row}">
                <DooTag v-bind="TYPE_INFO[row.type]?.tag">{{ TYPE_INFO[row.type] ? $L(TYPE_INFO[row.type].name) : $L('未知') }}</DooTag>
            </template>
            <template #cell-name="{row}">
                <button type="button" class="block max-w-full cursor-pointer truncate text-left hover:text-primary" @click="open(row)">{{ row.name || $L('未命名') }}</button>
            </template>
            <template #cell-source="{row}">{{ source(row) }}</template>
            <template #cell-action="{row}">
                <DooPopover confirm danger :title="removeTitle(row)" placement="left" @confirm="remove(row)">
                    <span class="cursor-pointer text-[13px] text-danger">{{ $L('删除') }}</span>
                </DooPopover>
            </template>
        </DooTable>
        <DooPage
            :current="page"
            :page-size="pageSize"
            :total="total"
            :disabled="loading"
            show-elevator
            show-sizer
            show-total
            @update:current="setPage"
            @update:page-size="setPageSize"
        />
    </DrawerPage>
</template>
