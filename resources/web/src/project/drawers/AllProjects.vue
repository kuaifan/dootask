<script setup lang="ts">
/**
 * 所有项目（管理员，用户菜单「所有项目」抽屉）：按项目名、类型、状态筛选，分页表格
 */
import {onMounted, reactive, ref} from 'vue'
import {get} from '@/api/client'
import {usePagedList, type PageData} from '@/api/paged'
import {$L} from '@/i18n'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import type {TableColumn} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import type {Project} from '../store'

type ProjectType = '' | 'personal' | 'all'
type ProjectStatus = '' | 'archived' | 'all'

const keys = reactive({name: '', type: '' as ProjectType, status: '' as ProjectStatus})
const filtering = ref(false)

const columns: TableColumn<Project>[] = [
    {key: 'id', title: 'ID', width: 80},
    {key: 'name', title: $L('项目名称'), minWidth: 100},
    {key: 'progress', title: $L('项目进度'), minWidth: 100},
    {key: 'owner', title: $L('负责人'), minWidth: 80},
    {key: 'creator', title: $L('创建人'), minWidth: 80},
    {key: 'created_at', title: $L('创建时间'), width: 168},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = !!(keys.name || keys.type || keys.status)
    const {data} = await get<PageData<Project>>('project/lists', {
        keys: {name: keys.name},
        all: 1,
        type: keys.type || 'team',
        archived: keys.status === 'archived' ? 'yes' : keys.status === 'all' ? 'all' : 'no',
        page: pageNo,
        pagesize,
    })
    return data
})

function cancelFilter() {
    Object.assign(keys, {name: '', type: '', status: ''})
    void search()
}

onMounted(load)
</script>

<template>
    <DrawerPage :title="$L('所有项目')" :loading="loading">
        <template #search>
            <DrawerSearchItem :label="$L('项目名')">
                <DooInput v-model="keys.name" clearable @enter="search" />
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('项目类型')" fit>
                <DooSelect v-model="keys.type">
                    <DooOption value="">{{ $L('团队项目') }}</DooOption>
                    <DooOption value="personal">{{ $L('个人项目') }}</DooOption>
                    <DooOption value="all">{{ $L('全部项目') }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('项目状态')" fit>
                <DooSelect v-model="keys.status">
                    <DooOption value="">{{ $L('未归档') }}</DooOption>
                    <DooOption value="archived">{{ $L('已归档') }}</DooOption>
                    <DooOption value="all">{{ $L('全部') }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
        </template>
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
            <template #cell-name="{row}">
                <div class="flex items-center">
                    <span class="min-w-0 truncate" :title="row.name">{{ row.name }}</span>
                    <DooTag v-if="row.archived_at" class="ml-1.5 shrink-0" type="danger" size="small">{{ $L('已归档') }}</DooTag>
                </div>
            </template>
            <template #cell-progress="{row}">
                <div class="leading-none">
                    <div>{{ row.task_complete ?? 0 }}/{{ row.task_num ?? 0 }}</div>
                    <DooProgress class="mt-0.5" :percent="row.task_percent ?? 0" :stroke-width="5" />
                </div>
            </template>
            <template #cell-owner="{row}">
                <div class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.owner_userid ?? 0" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.owner_userid ?? 0" />
                </div>
            </template>
            <template #cell-creator="{row}">
                <div class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.userid ?? 0" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.userid ?? 0" />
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
