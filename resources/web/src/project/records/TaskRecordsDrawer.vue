<script setup lang="ts">
/**
 * 已归档 / 已删除任务抽屉（1180 宽）：按关键词、任务状态、任务标签筛选，分页表格
 * - 已归档：查看、还原（先查所属列表是否已删除，已删除时提示会一并还原列表）、删除；已在本地还原过的显示「已还原」
 * - 已删除：还原
 * - 还原后打开该任务；操作时先从表格拿掉，结束后重拉当前页
 */
import {computed, ref, watch} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {usePagedList} from '@/api/paged'
import {$L} from '@/i18n'
import DrawerPage from '@/shell/DrawerPage.vue'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {runCommand} from '@/shell/commands'
import {archiveTask, removeTask, restoreTask} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import {loadProjectTags, type ProjectTag} from '@/task/tags/tags'
import type {TableColumn} from '@/ui/table'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import type {ProjectFlow} from '../flow-filter'
import {columnDeleted, emptyRecordKeys, hasRecordKeys, loadTaskRecords, recordStatusText, recordTagText, statusGroups, type TaskRecord, type TaskRecordKind} from '../task-records'

const {projectId, kind} = defineProps<{
    projectId: number
    kind: TaskRecordKind
}>()

const open = defineModel<boolean>('open', {default: false})

const taskStore = useTaskStore()
const keys = ref(emptyRecordKeys())
const filtering = ref(false)
const flows = ref<ProjectFlow[]>([])
const tags = ref<ProjectTag[]>([])
const groups = computed(() => statusGroups(flows.value))

/** 还原归档的确认气泡：正在检查的、已打开的任务和提示文字 */
const checkingId = ref(0)
const confirmId = ref(0)
const confirmTitle = ref('')

const archived = computed(() => kind === 'archived')

const columns = computed<TableColumn<TaskRecord>[]>(() => [
    {key: 'id', title: 'ID', width: 80},
    {key: 'name', title: $L('任务名称'), minWidth: 200, ellipsis: true},
    {key: 'status', title: $L('任务状态'), minWidth: 100, ellipsis: true},
    {key: 'tags', title: $L('任务标签'), minWidth: 100, ellipsis: true},
    ...archived.value
        ? [
                {key: 'complete_at', title: $L('完成时间'), width: 168},
                {key: 'archived_at', title: $L('归档时间'), width: 168},
                {key: 'archived_userid', title: $L('归档人员'), minWidth: 80},
            ]
        : [
                {key: 'created_at', title: $L('创建时间'), width: 168},
                {key: 'deleted_at', title: $L('删除时间'), width: 168},
                {key: 'deleted_userid', title: $L('删除人员'), minWidth: 80},
            ],
    {key: 'action', title: $L('操作'), width: archived.value ? 140 : 100, align: 'center'},
])

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = hasRecordKeys(keys.value)
    return loadTaskRecords(kind, projectId, keys.value, pageNo, pagesize)
})

watch(open, show => {
    if (!show) {
        return
    }
    keys.value = emptyRecordKeys()
    list.value = []
    void search()
    get<ProjectFlow[]>('project/flow/list', {project_id: projectId}).then(({data}) => flows.value = data, () => flows.value = [])
    loadProjectTags(projectId).then(data => tags.value = data, () => tags.value = [])
}, {immediate: true})

function cancelFilter() {
    keys.value = emptyRecordKeys()
    void search()
}

/** 已在本地还原过（任务列表里有且没归档） */
function restored(row: TaskRecord): boolean {
    const task = taskStore.find(row.id)
    return !!task && !task.archived_at
}

function openTask(row: TaskRecord) {
    runCommand('task.open', row.id)
}

async function operate(row: TaskRecord, action: () => Promise<string>, then?: () => void) {
    list.value = list.value.filter(({id}) => id !== row.id)
    try {
        toast.success(await action())
        then?.()
    } catch (error) {
        alertApiError(error)
    } finally {
        void load()
    }
}

async function checkRecovery(row: TaskRecord) {
    if (checkingId.value) {
        return
    }
    checkingId.value = row.id
    try {
        const deleted = await columnDeleted(row.column_id)
        confirmTitle.value = deleted ? $L('检测到所属的任务列表已被删除，该操作将会还原任务列表，你确定要还原归档吗？') : $L('你确定要还原归档吗？')
        confirmId.value = row.id
    } catch (error) {
        alertApiError(error)
    } finally {
        checkingId.value = 0
    }
}

function recoverArchived(row: TaskRecord) {
    void operate(row, () => archiveTask(row.id, true), () => openTask(row))
}

function remove(row: TaskRecord) {
    void operate(row, () => removeTask(row.id))
}

function recoverDeleted(row: TaskRecord) {
    void operate(row, () => restoreTask(row.id), () => openTask(row))
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="1180">
        <DrawerPage :title="archived ? $L('归档的任务') : $L('删除的任务')" :loading="loading">
            <template #search>
                <DrawerSearchItem :label="$L('关键词')">
                    <DooInput v-model="keys.name" :placeholder="$L('ID、名称、描述...')" clearable @enter="search" />
                </DrawerSearchItem>
                <DrawerSearchItem :label="$L('任务状态')" fit>
                    <DooSelect v-model="keys.status" :placeholder="$L('全部')">
                        <DooOption value="">{{ $L('全部') }}</DooOption>
                        <DooOptionGroup v-for="group in groups" :key="group.label" :label="group.label">
                            <DooOption v-for="option in group.options" :key="option.value" :value="option.value" :label="option.label">
                                <span class="flex items-center gap-2">
                                    <span v-if="option.tone" class="size-2 shrink-0 rounded-full bg-(--tone)" :style="{'--tone': option.tone}" />
                                    {{ option.name }}
                                </span>
                            </DooOption>
                        </DooOptionGroup>
                    </DooSelect>
                </DrawerSearchItem>
                <DrawerSearchItem :label="$L('任务标签')" fit>
                    <DooSelect v-model="keys.tag" :placeholder="$L('全部')">
                        <DooOption value="">{{ $L('全部') }}</DooOption>
                        <DooOption v-for="tag in tags" :key="tag.id" :value="tag.name" :label="tag.name">
                            <span class="flex items-center gap-2">
                                <span class="size-2 shrink-0 rounded-full bg-(--tone)" :style="{'--tone': tag.color || 'var(--color-text-4)'}" />
                                {{ tag.name }}
                            </span>
                        </DooOption>
                    </DooSelect>
                </DrawerSearchItem>
                <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" placement="right" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
            </template>
            <DooTable :columns="columns" :data="list" :loading="loading" :empty-text="emptyText" stripe>
                <template #cell-name="{row}">
                    <span v-if="archived" class="cursor-pointer hover:text-primary" @click="openTask(row)">{{ row.name }}</span>
                    <template v-else>{{ row.name }}</template>
                </template>
                <template #cell-status="{row}">{{ recordStatusText(row) }}</template>
                <template #cell-tags="{row}">{{ recordTagText(row) }}</template>
                <template #cell-complete_at="{row}">
                    <template v-if="row.complete_at">{{ row.complete_at }}</template>
                    <span v-else class="text-danger">{{ $L('未完成') }}</span>
                </template>
                <template #cell-archived_userid="{row}">
                    <div v-if="row.archived_userid" class="flex items-center gap-1.5">
                        <UserAvatar :userid="row.archived_userid" :size="24" />
                        <UserName class="min-w-0 truncate" :userid="row.archived_userid" />
                    </div>
                    <DooTag v-else>{{ $L('系统自动') }}</DooTag>
                </template>
                <template #cell-deleted_userid="{row}">
                    <div v-if="row.deleted_userid" class="flex items-center gap-1.5">
                        <UserAvatar :userid="row.deleted_userid" :size="24" />
                        <UserName class="min-w-0 truncate" :userid="row.deleted_userid" />
                    </div>
                    <template v-else>-</template>
                </template>
                <template #cell-action="{row}">
                    <div v-if="!archived" class="flex items-center justify-center text-[13px]">
                        <DooPopover confirm :title="$L('你确定要还原删除吗？')" placement="left" @confirm="recoverDeleted(row)">
                            <span class="cursor-pointer text-primary">{{ $L('还原') }}</span>
                        </DooPopover>
                    </div>
                    <div v-else-if="restored(row)" class="text-center text-text-3">{{ $L('已还原') }}</div>
                    <div v-else class="flex items-center justify-center gap-1.5 text-[13px] whitespace-nowrap">
                        <!-- 不换行：窄时宁可横向滚动也不要一字一行 -->
                        <span class="cursor-pointer text-primary" @click="openTask(row)">{{ $L('查看') }}</span>
                        <DooPopover
                            confirm
                            trigger="manual"
                            :open="confirmId === row.id"
                            :title="confirmTitle"
                            :width="240"
                            placement="left"
                            @update:open="value => confirmId = value ? row.id : 0"
                            @confirm="recoverArchived(row)"
                        >
                            <span class="inline-flex cursor-pointer items-center text-primary" @click="checkRecovery(row)">
                                <DooSpin v-if="checkingId === row.id" class="*:text-[13px]" />
                                <template v-else>{{ $L('还原') }}</template>
                            </span>
                        </DooPopover>
                        <DooPopover confirm danger :title="$L('你确定要删除任务吗？')" placement="left" @confirm="remove(row)">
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
    </DooDrawer>
</template>
