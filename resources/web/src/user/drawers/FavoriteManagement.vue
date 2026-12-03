<script setup lang="ts">
/**
 * 我的收藏（应用中心 / 用户菜单抽屉）：按类型筛选，分页表格；名称点开对应内容，备注可改，可取消收藏（要确认）
 * - 接口按类型分组返回同一页的数据，合并后按收藏时间倒序
 * - 打开项目后关闭抽屉；打开消息时在消息页（会话显示在抽屉下面）才关闭抽屉
 */
import {onMounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'
import {get} from '@/api/client'
import {usePagedList} from '@/api/paged'
import {editFavoriteRemark, toggleFavorite, type FavoriteType} from '@/app/favorite'
import {goForward} from '@/app/navigation'
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {closeDrawer} from '@/shell/drawers'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {runCommand} from '@/shell/commands'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import type {TableColumn} from '@/ui/table'
import {formatSize} from '@/utils/size'

interface Favorite {
    type: FavoriteType
    id: number
    name: string
    remark: string
    favorited_at: string
    project_name?: string
    complete_at?: string | null
    flow_item_name?: string
    flow_item_status?: string
    flow_item_color?: string
    archived_at?: string | null
    size?: number
    image_url?: string
    image_width?: number
    image_height?: number
    dialog_id?: number
}

interface FavoritesData {
    data: Record<'tasks' | 'projects' | 'files' | 'messages', Omit<Favorite, 'type'>[]>
    total: number
    current_page: number
}

const router = useRouter()
const type = ref<FavoriteType | ''>('')
const filtering = ref(false)

const TYPES: {type: FavoriteType, name: string, tag: {type?: 'success' | 'warning' | 'primary', color?: string}}[] = [
    {type: 'task', name: '任务', tag: {type: 'success'}},
    {type: 'project', name: '项目', tag: {color: 'var(--color-dashboard-purple)'}},
    {type: 'file', name: '文件', tag: {type: 'warning'}},
    {type: 'message', name: '消息', tag: {type: 'primary'}},
]
const TYPE_INFO = Object.fromEntries(TYPES.map(item => [item.type, item])) as Record<FavoriteType, typeof TYPES[number]>

const columns: TableColumn<Favorite>[] = [
    {key: 'type', title: $L('类型'), width: 80},
    {key: 'name', title: $L('名称'), minWidth: 200, ellipsis: true},
    {key: 'remark', title: $L('备注'), minWidth: 120, ellipsis: true},
    {key: 'project_name', title: $L('所属项目'), minWidth: 120, ellipsis: true},
    {key: 'status', title: $L('状态'), width: 110},
    {key: 'favorited_at', title: $L('收藏时间'), width: 168},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
]

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = !!type.value
    const {data} = await get<FavoritesData>('users/favorites', {type: type.value || undefined, page: pageNo, pagesize})
    const {tasks, projects, files, messages} = data.data
    const rows: Favorite[] = [
        ...tasks.map(item => ({...item, type: 'task' as const})),
        ...projects.map(item => ({...item, type: 'project' as const})),
        ...files.map(item => ({...item, type: 'file' as const})),
        ...messages.map(item => ({...item, type: 'message' as const})),
    ].sort((a, b) => b.favorited_at.localeCompare(a.favorited_at))
    return {current_page: data.current_page, total: data.total, data: rows}
}, () => $L('没有相关的收藏'))

watch(type, () => void search())

function cancelFilter() {
    type.value = ''
}

function open(row: Favorite) {
    switch (row.type) {
        case 'task':
            runCommand('task.open', row.id)
            break
        case 'project':
            goForward({name: 'manage-project', params: {projectId: row.id}})
            closeDrawer()
            break
        case 'file':
            if (row.image_url) {
                runCommand('media.preview', {index: 0, list: [{src: row.image_url, width: row.image_width ?? 0, height: row.image_height ?? 0}]})
            } else {
                openWindow(apiUrl(`../single/file/${row.id}`), {name: `file-${row.id}`, title: `${row.name} (${formatSize(row.size ?? 0)})`})
            }
            break
        case 'message':
            runCommand('dialog.locate', {dialogId: row.dialog_id ?? 0, msgId: row.id})
            if (router.currentRoute.value.name === 'manage-messenger') {
                closeDrawer()
            }
            break
    }
}

function editRemark(row: Favorite) {
    editFavoriteRemark(row.type, row.id, row.remark ?? '', remark => {
        list.value = list.value.map(item => item.type === row.type && item.id === row.id ? {...item, remark} : item)
    })
}

function cancelTitle(row: Favorite): string {
    return $L('确定要取消收藏"(*)"吗？', row.name)
}

async function cancel(row: Favorite) {
    if (await toggleFavorite(row.type, row.id) === false) {
        void load()
    }
}

onMounted(load)
</script>

<template>
    <DrawerPage :title="$L('我的收藏')" :loading="loading">
        <template #search>
            <DrawerSearchItem :label="$L('收藏类型')" fit>
                <DooSelect v-model="type">
                    <DooOption value="">{{ $L('全部类型') }}</DooOption>
                    <DooOption v-for="item in TYPES" :key="item.type" :value="item.type">{{ $L(item.name) }}</DooOption>
                </DooSelect>
            </DrawerSearchItem>
            <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
        </template>
        <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
            <template #cell-type="{row}">
                <DooTag v-bind="TYPE_INFO[row.type].tag">{{ $L(TYPE_INFO[row.type].name) }}</DooTag>
            </template>
            <template #cell-name="{row}">
                <button type="button" class="block max-w-full cursor-pointer truncate text-left hover:text-primary" @click="open(row)">{{ row.name }}</button>
            </template>
            <template #cell-remark="{row}">
                <button type="button" class="block max-w-full cursor-pointer truncate text-left" :class="!row.remark && 'text-text-4'" @click="editRemark(row)">{{ row.remark || $L('修改备注') }}</button>
            </template>
            <template #cell-project_name="{row}">{{ row.project_name || '-' }}</template>
            <template #cell-status="{row}">
                <template v-if="row.type === 'task'">
                    <TaskFlowTag v-if="row.flow_item_name" :name="row.flow_item_name" :status="row.flow_item_status ?? ''" :color="row.flow_item_color ?? ''" />
                    <DooTag v-else :type="row.complete_at ? 'success' : 'info'">{{ row.complete_at ? $L('已完成') : $L('进行中') }}</DooTag>
                </template>
                <DooTag v-else-if="row.type === 'project'" :type="row.archived_at ? 'warning' : 'success'">{{ row.archived_at ? $L('已归档') : $L('正常') }}</DooTag>
                <template v-else>-</template>
            </template>
            <template #cell-action="{row}">
                <DooPopover confirm danger :title="cancelTitle(row)" placement="left" @confirm="cancel(row)">
                    <span class="cursor-pointer text-[13px] text-danger">{{ $L('取消收藏') }}</span>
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
