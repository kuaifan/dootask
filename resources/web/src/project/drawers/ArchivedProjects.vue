<script setup lang="ts">
/**
 * 已归档的项目（用户菜单抽屉）：按项目名筛选，分页表格；可还原、删除（都要确认）
 * - 还原后重拉该项目放回列表；删除走项目 store（从本地一并删掉）
 */
import {onMounted, ref} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {usePagedList, type PageData} from '@/api/paged'
import {$L} from '@/i18n'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import type {TableColumn} from '@/ui/table'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {useProjectStore, type Project} from '../store'

const projects = useProjectStore()
const name = ref('')
const filtering = ref(false)

const columns: TableColumn<Project>[] = [
    {key: 'id', title: 'ID', width: 80},
    {key: 'name', title: $L('项目名称'), minWidth: 200, ellipsis: true},
    {key: 'archived_at', title: $L('归档时间'), width: 168},
    {key: 'archived_userid', title: $L('归档人员'), minWidth: 80},
    {key: 'owner', title: $L('负责人'), minWidth: 80},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = !!name.value
    const {data} = await get<PageData<Project>>('project/lists', {
        keys: {name: name.value},
        archived: 'yes',
        page: pageNo,
        pagesize,
    })
    return data
})

function cancelFilter() {
    name.value = ''
    void search()
}

/** 先从表格里拿掉，结束后重拉当前页 */
async function operate(row: Project, action: () => Promise<unknown>) {
    list.value = list.value.filter(({id}) => id !== row.id)
    try {
        await action()
    } catch (error) {
        alertApiError(error)
    } finally {
        void load()
    }
}

function recover(row: Project) {
    return operate(row, async () => {
        await get('project/archived', {project_id: row.id, type: 'recovery'})
        projects.loadOne(row.id).catch(() => {})
    })
}

function remove(row: Project) {
    return operate(row, async () => toast.success(await projects.remove(row.id)))
}

onMounted(load)
</script>

<template>
    <DrawerPage :title="$L('归档的项目')" :loading="loading">
        <template #search>
            <DrawerSearchItem :label="$L('项目名')">
                <DooInput v-model="name" clearable @enter="search" />
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
        </template>
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
            <template #cell-archived_userid="{row}">
                <div v-if="row.archived_userid" class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.archived_userid" :size="24" />
                    <UserName class="min-w-0 truncate" :userid="row.archived_userid" />
                </div>
                <DooTag v-else>{{ $L('系统自动') }}</DooTag>
            </template>
            <template #cell-owner="{row}">
                <div class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.owner_userid ?? 0" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.owner_userid ?? 0" />
                </div>
            </template>
            <template #cell-action="{row}">
                <div class="flex items-center justify-center gap-2 text-[13px]">
                    <DooPopover confirm :title="$L('你确定要还原归档吗？')" placement="left" @confirm="recover(row)">
                        <span class="cursor-pointer text-primary">{{ $L('还原') }}</span>
                    </DooPopover>
                    <DooPopover confirm danger :title="$L('你确定要删除项目吗？')" placement="left" @confirm="remove(row)">
                        <span class="cursor-pointer text-danger">{{ $L('删除') }}</span>
                    </DooPopover>
                </div>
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
