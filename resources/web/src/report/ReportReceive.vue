<script setup lang="ts">
/**
 * 收到的汇报（汇报抽屉第二个标签）：按关键词、部门、类型、状态、汇报时间筛选；分页表格，我未读的标"未读"
 * - 查看后本地标为已读；勾选后批量标记已读 / 未读（先确认）、分享到消息（每次最多 20 份）
 * - 看过、标记过之后通知父组件刷新未读数
 */
import {onMounted, reactive, ref} from 'vue'
import {get, post} from '@/api/client'
import {usePagedList, type PageData} from '@/api/paged'
import {$L} from '@/i18n'
import {shellOpenNative} from '@/shared-webview/shell'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {dialog} from '@/ui/dialog'
import type {TableColumn, TableRowKey} from '@/ui/table'
import {toast} from '@/ui/toast'
import {type Department, type DepartmentNode, departmentTree} from '@/user/department'
import {useUserStore} from '@/user/store'
import {reportPeriod, reportTitle, reportTypeLabel, reportUnread, searchKeys} from './rules'
import ReportShareModal from './ReportShareModal.vue'
import type {ReportItem, ReportReceiver, ReportType} from './types'

type Action = '' | 'read' | 'unread' | 'share'

const emit = defineEmits<{
    view: [report: ReportItem]
    /** 已读状态变了（查看、批量标记） */
    read: []
}>()

const MAX_SHARE = 20

const user = useUserStore()

const keys = reactive({
    key: '',
    department_id: '' as '' | number,
    type: '' as '' | ReportType,
    status: '' as '' | 'unread' | 'read',
    created_at: [] as string[],
})
const filtering = ref(false)
const departments = ref<DepartmentNode[]>([])
const selection = ref<TableRowKey[]>([])
const action = ref<Action>('')
const shareOpen = ref(false)
const shareReports = ref<ReportItem[]>([])

const columns: TableColumn<ReportItem>[] = [
    {key: 'title', title: $L('标题'), minWidth: 180, sortable: true, value: row => reportTitle(row.title)},
    {key: 'time', title: $L('时间'), minWidth: 180, ellipsis: true, sortable: true, value: row => reportPeriod(row.title) || '-'},
    {key: 'type', title: $L('类型'), width: 90, sortable: true, value: row => reportTypeLabel(row.type)},
    {key: 'receive_at', title: $L('接收时间'), width: 180, align: 'center', sortable: true},
    {key: 'action', title: $L('操作'), width: 90, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = !!(keys.key || keys.department_id || keys.type || keys.status || keys.created_at.length)
    const {data} = await get<PageData<ReportItem>>('report/receive', {keys: searchKeys(keys), page: pageNo, pagesize})
    selection.value = []
    return data
})

function cancelFilter() {
    Object.assign(keys, {key: '', department_id: '', type: '', status: '', created_at: []})
    void search()
}

async function loadDepartments() {
    try {
        const {data} = await get<Department[]>('users/department/list')
        departments.value = departmentTree(Array.isArray(data) ? data : [])
    } catch (error) {
        console.warn('[report]', error)
    }
}

onMounted(() => {
    void load()
    void loadDepartments()
})

/** 查看后本地标为已读 */
function view(row: ReportItem) {
    emit('view', row)
    if (reportUnread(row, user.userId)) {
        const markRead = (receiver: ReportReceiver) => receiver.userid === user.userId ? {...receiver, pivot: {...receiver.pivot, read: 1}} : receiver
        list.value = list.value.map(item => item.id === row.id ? {...item, receives_user: item.receives_user.map(markRead)} : item)
        emit('read')
    }
}

function selectedReports(): ReportItem[] {
    return list.value.filter(item => selection.value.includes(item.id))
}

function mark(type: 'read' | 'unread') {
    void dialog.confirm({
        content: type === 'read' ? $L('你确定要标记已读吗？') : $L('你确定要标记未读吗？'),
        onOk: async () => {
            const {msg} = await post('report/mark', {id: [...selection.value], action: type})
            void load()
            emit('read')
            return msg
        },
    })
}

function execute() {
    if (selection.value.length === 0) {
        toast.warning($L('请选择汇报'))
        return
    }
    switch (action.value) {
        case 'read':
        case 'unread':
            mark(action.value)
            break
        case 'share':
            if (selection.value.length > MAX_SHARE) {
                toast.warning($L('每次最多分享(*)个', MAX_SHARE))
                return
            }
            shareReports.value = selectedReports()
            if (shellOpenNative('reportShare', {ids: shareReports.value.map(({id}) => id).join(','), titles: shareReports.value.map(({title}) => title).join('\n')})) {
                break
            }
            shareOpen.value = true
            break
        default:
            toast.warning($L('请选择执行方式'))
    }
}

defineExpose({load})
</script>

<template>
    <div class="flex h-full flex-col">
        <div class="flex flex-wrap items-center gap-x-[18px]">
            <DrawerSearchItem :label="$L('关键词')">
                <DooInput v-model="keys.key" :placeholder="$L('输入关键词搜索')" clearable @enter="search" />
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('汇报部门')" fit>
                <DooSelect v-model="keys.department_id">
                    <DooOption value="">{{ $L('全部') }}</DooOption>
                    <DooOption v-for="item in departments" :key="item.id" :value="item.id" :label="item.label">
                        <span :style="{paddingLeft: `${item.depth * 18}px`}">{{ item.name }}</span>
                    </DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('汇报类型')" fit>
                <DooSelect v-model="keys.type">
                    <DooOption value="">{{ $L('全部') }}</DooOption>
                    <DooOption value="weekly">{{ $L('周报') }}</DooOption>
                    <DooOption value="daily">{{ $L('日报') }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('汇报状态')" fit>
                <DooSelect v-model="keys.status">
                    <DooOption value="">{{ $L('全部') }}</DooOption>
                    <DooOption value="unread">{{ $L('仅未读') }}</DooOption>
                    <DooOption value="read">{{ $L('仅已读') }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DrawerSearchItem :label="$L('汇报时间')">
                <DooDatePicker v-model="keys.created_at" type="daterange" value-format="YYYY-MM-DD" :placeholder="$L('请选择时间')" />
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
        </div>
        <div class="flex min-h-0 flex-1 flex-col">
            <DooTable v-model:selection="selection" fill :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" selectable stripe>
                <template #cell-title="{row}">
                    <div class="flex items-center gap-1.5">
                        <DooTag v-if="reportUnread(row, user.userId)" class="shrink-0" type="warning" size="small">{{ $L('未读') }}</DooTag>
                        <span class="min-w-0 truncate" :title="reportTitle(row.title)">{{ reportTitle(row.title) }}</span>
                    </div>
                </template>
                <template #cell-action="{row}">
                    <div class="flex items-center justify-center text-[13px]">
                        <span class="cursor-pointer text-primary" @click="view(row)">{{ $L('查看') }}</span>
                    </div>
                </template>
            </DooTable>
        </div>
        <div class="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
                <DooSelect v-model="action" class="w-32" :disabled="selection.length === 0" :placeholder="$L('请选择')">
                    <DooOption value="read">{{ $L('标记已读') }}</DooOption>
                    <DooOption value="unread">{{ $L('标记未读') }}</DooOption>
                    <DooOption value="share">{{ $L('分享到消息') }}</DooOption>
                </DooSelect>
                <DooButton class="shrink-0" type="primary" :loading="loading" :disabled="!action || selection.length === 0" @click="execute">
                    {{ $L('执行') }}<template v-if="selection.length > 0">({{ selection.length }})</template>
                </DooButton>
            </div>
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
        </div>
        <ReportShareModal v-model:open="shareOpen" :reports="shareReports" />
    </div>
</template>
