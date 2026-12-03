<script setup lang="ts">
/**
 * 我的汇报（汇报抽屉第一个标签）：按关键词、类型、汇报时间筛选，右上新增报告；分页表格，操作为编辑、查看
 * 父组件保存成功后调 expose 的 load 刷新
 */
import {onMounted, reactive, ref} from 'vue'
import {Plus} from 'lucide-vue-next'
import {get} from '@/api/client'
import {usePagedList, type PageData} from '@/api/paged'
import {$L} from '@/i18n'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import type {TableColumn} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import {reportPeriod, reportTitle, reportTypeLabel, searchKeys} from './rules'
import type {ReportItem, ReportType} from './types'

const emit = defineEmits<{
    view: [report: ReportItem]
    /** 编辑（0 为新增） */
    edit: [id: number]
}>()

const keys = reactive({key: '', type: '' as '' | ReportType, created_at: [] as string[]})
const filtering = ref(false)

const columns: TableColumn<ReportItem>[] = [
    {key: 'title', title: $L('标题'), minWidth: 180, ellipsis: true, value: row => reportTitle(row.title)},
    {key: 'time', title: $L('时间'), minWidth: 180, ellipsis: true, sortable: true, value: row => reportPeriod(row.title) || '-'},
    {key: 'type', title: $L('类型'), width: 90, align: 'center', value: row => reportTypeLabel(row.type)},
    {key: 'created_at', title: $L('汇报时间'), width: 180, align: 'center'},
    {key: 'receives', title: $L('汇报对象'), width: 90, align: 'center'},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = !!(keys.key || keys.type || keys.created_at.length)
    const {data} = await get<PageData<ReportItem>>('report/my', {keys: searchKeys(keys), page: pageNo, pagesize})
    return data
})

function cancelFilter() {
    Object.assign(keys, {key: '', type: '', created_at: []})
    void search()
}

onMounted(load)

defineExpose({load})
</script>

<template>
    <div class="flex h-full flex-col">
        <div class="flex items-start gap-3">
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-[18px]">
                <DrawerSearchItem :label="$L('关键词')">
                    <DooInput v-model="keys.key" :placeholder="$L('输入关键词搜索')" clearable @enter="search" />
                </DrawerSearchItem>
                <DrawerSearchItem :label="$L('汇报类型')" fit>
                    <DooSelect v-model="keys.type">
                        <DooOption value="">{{ $L('全部') }}</DooOption>
                        <DooOption value="weekly">{{ $L('周报') }}</DooOption>
                        <DooOption value="daily">{{ $L('日报') }}</DooOption>
                    </DooSelect>
                </DrawerSearchItem>
                <DrawerSearchItem :label="$L('汇报时间')">
                    <DooDatePicker v-model="keys.created_at" type="daterange" value-format="YYYY-MM-DD" :placeholder="$L('请选择时间')" />
                </DrawerSearchItem>
                <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
            </div>
            <DooButton class="shrink-0" type="primary" :icon="Plus" @click="emit('edit', 0)">{{ $L('新增报告') }}</DooButton>
        </div>
        <div class="flex min-h-0 flex-1 flex-col">
            <DooTable fill :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
                <template #cell-receives="{row}">
                    <div v-if="row.receives.length === 0">-</div>
                    <div v-else class="flex items-center justify-center gap-1">
                        <template v-if="row.receives.length <= 2">
                            <UserAvatar v-for="userid in row.receives" :key="userid" :userid="userid" :size="22" />
                        </template>
                        <template v-else>
                            <UserAvatar :userid="row.receives[0]!" :size="22" />
                            <span class="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-fill px-1 text-[12px] text-text-2">+{{ row.receives.length - 1 }}</span>
                        </template>
                    </div>
                </template>
                <template #cell-action="{row}">
                    <div class="flex items-center justify-center gap-2 text-[13px]">
                        <span class="cursor-pointer text-primary" @click="emit('edit', row.id)">{{ $L('编辑') }}</span>
                        <span class="cursor-pointer text-primary" @click="emit('view', row)">{{ $L('查看') }}</span>
                    </div>
                </template>
            </DooTable>
        </div>
        <DooPage
            class="mt-5 shrink-0 justify-center"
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
    </div>
</template>
