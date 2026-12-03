<script setup lang="ts">
/**
 * 举报管理（管理员，应用中心「举报管理」抽屉）：按类型、状态筛选，分页表格
 * - 类型、原因单行省略，点击看全文；举报图用全局查看器预览
 * - 待处理的可"处理"，都可"删除"，确认后提交并刷新
 */
import {computed, onMounted, reactive, ref} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {usePagedList, type PageData} from '@/api/paged'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {dialog} from '@/ui/dialog'
import type {TableColumn} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {type Complaint, complaintImages, complaintTypes} from './complaint'

const keys = reactive({type: '' as number | '', status: '' as number | ''})
const filtering = ref(false)
const types = computed(complaintTypes)

const typeLabel = (type: number) => types.value.find(item => item.id === type)?.label ?? '-'

const columns = computed<TableColumn<Complaint>[]>(() => [
    {key: 'id', title: 'ID', width: 80},
    {key: 'type', title: $L('举报类型'), minWidth: 120},
    {key: 'status', title: $L('状态'), minWidth: 80},
    {key: 'reason', title: $L('举报原因'), minWidth: 150},
    {key: 'imgs', title: $L('举报图'), minWidth: 85},
    {key: 'userid', title: $L('举报人'), minWidth: 100},
    {key: 'created_at', title: $L('创建时间'), width: 168},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
])

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = keys.type !== '' || keys.status !== ''
    const {data} = await get<PageData<Complaint>>('complaint/lists', {
        ...keys.type !== '' ? {type: keys.type} : {},
        ...keys.status !== '' ? {status: keys.status} : {},
        page: pageNo,
        pagesize,
    })
    return data
})

function cancelFilter() {
    Object.assign(keys, {type: '', status: ''})
    void search()
}

function showText(title: string, content: string) {
    void dialog.info({title, content})
}

function preview(row: Complaint) {
    runCommand('media.preview', {index: 0, list: complaintImages(row.imgs)})
}

async function action(row: Complaint, type: 'handle' | 'delete') {
    try {
        await post('complaint/action', {id: row.id, type})
    } catch (error) {
        alertApiError(error)
    } finally {
        void load()
    }
}

onMounted(load)
</script>

<template>
    <DrawerPage :title="$L('举报管理')" :loading="loading">
        <template #search>
            <DrawerSearchItem :label="$L('举报类型')" fit>
                <DooSelect v-model="keys.type">
                    <DooOption value="">{{ $L('全部') }}</DooOption>
                    <DooOption v-for="item in types" :key="item.id" :value="item.id">{{ item.label }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('举报状态')" fit>
                <DooSelect v-model="keys.status">
                    <DooOption value="">{{ $L('全部') }}</DooOption>
                    <DooOption :value="0">{{ $L('待处理') }}</DooOption>
                    <DooOption :value="1">{{ $L('已处理') }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
        </template>
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
            <template #cell-type="{row}">
                <button type="button" class="block max-w-full cursor-pointer truncate" @click="showText($L('举报类型'), typeLabel(row.type))">{{ typeLabel(row.type) }}</button>
            </template>
            <template #cell-status="{row}">
                <span :class="row.status === 0 ? 'text-danger' : ''">{{ row.status === 0 ? $L('待处理') : $L('已处理') }}</span>
            </template>
            <template #cell-reason="{row}">
                <button type="button" class="block max-w-full cursor-pointer truncate" @click="showText($L('举报原因'), row.reason)">{{ row.reason }}</button>
            </template>
            <template #cell-imgs="{row}">
                <button v-if="complaintImages(row.imgs).length > 0" type="button" class="cursor-pointer text-link hover:underline" @click="preview(row)">{{ $L('点击查看') }}</button>
                <span v-else>-</span>
            </template>
            <template #cell-userid="{row}">
                <div class="flex items-center gap-1.5">
                    <UserAvatar :userid="row.userid" :size="22" />
                    <UserName class="min-w-0 truncate" :userid="row.userid" />
                </div>
            </template>
            <template #cell-action="{row}">
                <div class="flex items-center justify-center gap-2 text-[13px]">
                    <DooPopover v-if="row.status === 0" confirm :title="$L('你确定要处理吗？')" placement="left" @confirm="action(row, 'handle')">
                        <button type="button" class="cursor-pointer text-primary">{{ $L('处理') }}</button>
                    </DooPopover>
                    <DooPopover confirm danger :title="$L('你确定要删除吗？')" placement="left" @confirm="action(row, 'delete')">
                        <button type="button" class="cursor-pointer text-danger">{{ $L('删除') }}</button>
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
