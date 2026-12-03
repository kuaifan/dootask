<script setup lang="ts">
/**
 * 任务流转记录（系统设置开启后才有）：谁在什么时候把负责人从谁换成谁、状态怎么变、留言；按日期分段，往前翻页
 * - 有指派权限时可「指派负责人」（460 宽弹窗）：管理范围外的负责人保留不可移除，底部汇总保留 / 新增 / 移除
 * - assign-button 时右上角显示「指派」按钮；不显示时由使用方读 canAssign / optionsLoading 自己放按钮，调 openAssign()
 * - 任务更新（updated_at 变化）时重新拉；切换任务、负责人视角部门变化时清空重拉
 */
import {computed, onMounted, ref, watch} from 'vue'
import {ChevronRight, CircleUserRound, LoaderCircle, UserPlus} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useOwnerViewStore} from '@/project/owner-view'
import UserSelect from '@/user/select/UserSelect.vue'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {toast} from '@/ui/toast'
import {dayjs} from '@/utils/dayjs'
import {assignableUsers, assignOwners, fetchAssignOptions, fetchHandoffs, flowChanged, handoffFlowName as flowName, ownersChanged, sourceLabel, stateChanges, type AssignOptions, type HandoffRecord} from '../handoff'
import type {Task} from '../types'

const MAX_OWNERS = 10

const {task, assignButton = true, spinner = true} = defineProps<{
    task: Task
    assignButton?: boolean
    spinner?: boolean
}>()

const emit = defineEmits<{
    loading: [loading: boolean]
}>()

const ownerView = useOwnerViewStore()

const records = ref<HandoffRecord[]>([])
const loading = ref(false)
const error = ref('')
const hasMore = ref(false)
const canAssign = ref(false)
const optionsLoading = ref(false)
const assignOpen = ref(false)
const saving = ref(false)
const options = ref<AssignOptions | null>(null)
const selected = ref<number[]>([])
const note = ref('')
let requestId = 0

const departmentIds = computed(() => ownerView.query() ?? 'all')

const selectableUsers = computed(() => {
    return options.value ? assignableUsers(options.value) : []
})

const targetOwners = computed(() => [...new Set([...selected.value, ...options.value?.protected ?? []])].sort((a, b) => a - b))

const changes = computed(() => {
    const before = options.value?.owners ?? []
    const after = targetOwners.value
    return [
        {label: $L('保留'), ids: before.filter(id => after.includes(id))},
        {label: $L('新增'), ids: after.filter(id => !before.includes(id))},
        {label: $L('移除'), ids: before.filter(id => !after.includes(id))},
    ]
})

watch(loading, value => emit('loading', value))
watch(() => task.id, () => {
    assignOpen.value = false
    void load(true, true)
})
watch(() => task.updated_at, () => void load(true))
watch(departmentIds, () => {
    assignOpen.value = false
    void load(true, true)
})
onMounted(() => void load(true))

async function load(reset = true, clear = false) {
    const id = ++requestId
    loading.value = true
    error.value = ''
    // 切换任务或权限范围时清空；刷新同一任务时保留内容直到响应返回
    if (clear) {
        records.value = []
        canAssign.value = false
        hasMore.value = false
    }
    try {
        const data = await fetchHandoffs(task.id, reset ? 0 : records.value.at(-1)?.id ?? 0)
        if (id !== requestId) {
            return
        }
        records.value = reset ? data.lists : [...records.value, ...data.lists]
        hasMore.value = data.has_more
        canAssign.value = data.can_assign
    } catch (err) {
        if (id === requestId) {
            records.value = []
            canAssign.value = false
            hasMore.value = false
            error.value = err instanceof ApiError && err.message ? err.message : $L('加载失败')
        }
    } finally {
        if (id === requestId) {
            loading.value = false
        }
    }
}

async function openAssign() {
    const taskId = task.id
    const departments = departmentIds.value
    optionsLoading.value = true
    try {
        const data = await fetchAssignOptions(taskId)
        if (taskId !== task.id || departments !== departmentIds.value) {
            return
        }
        options.value = data
        selected.value = [...data.owners]
        note.value = ''
        assignOpen.value = true
    } catch (err) {
        alertApiError(err)
    } finally {
        optionsLoading.value = false
    }
}

async function submit() {
    const value = options.value
    if (!value || saving.value) {
        return
    }
    if (targetOwners.value.length > MAX_OWNERS) {
        toast.error($L('任务负责人最多不能超过10个'))
        return
    }
    if (JSON.stringify(targetOwners.value) === JSON.stringify(value.owners)) {
        toast.error($L('负责人未发生变化'))
        return
    }
    if (value.note_required && !note.value.trim()) {
        toast.error($L('请填写指派留言'))
        return
    }
    saving.value = true
    try {
        await assignOwners(task.id, targetOwners.value, value.version, note.value.trim())
        assignOpen.value = false
        void load(true)
        toast.success($L('指派成功'))
    } catch (err) {
        alertApiError(err)
    } finally {
        saving.value = false
    }
}

const dateText = (value: string) => dayjs(value).format('YYYY-MM-DD')
const timeText = (value: string) => dayjs(value).format('YYYY-MM-DD HH:mm')

defineExpose({canAssign, optionsLoading, openAssign, reload: () => load(true)})
</script>

<template>
    <div class="relative pt-2 pr-2.5 pl-6 text-text-2">
        <div
            v-if="canAssign && assignButton"
            class="mb-6 flex items-center justify-end"
            :class="records.length > 0 && 'absolute top-2 right-2.5 mb-0'"
        >
            <DooButton size="small" type="primary" :loading="optionsLoading" :icon="UserPlus" @click="openAssign">{{ $L('指派') }}</DooButton>
        </div>
        <div v-if="records.length > 0" class="flex flex-col gap-6">
            <div v-for="(item, index) in records" :key="item.id">
                <div v-if="index === 0 || dateText(item.created_at) !== dateText(records[index - 1]!.created_at)" class="mb-[15px] text-text-4">{{ dateText(item.created_at) }}</div>
                <div v-if="item.userid" class="flex max-w-[240px] items-center gap-1.5">
                    <UserAvatar :userid="item.userid" :size="18" />
                    <UserName :userid="item.userid" class="truncate text-[13px]" />
                </div>
                <div v-else class="flex items-center gap-1 text-[13px] text-text-3"><DooIcon :icon="CircleUserRound" class="text-[18px]" /> {{ $L('系统') }}</div>
                <div class="pt-2.5 pl-[35px] text-[13px] leading-[1.8] wrap-anywhere">
                    <div>{{ sourceLabel(item) }}</div>
                    <div v-if="ownersChanged(item)" class="mt-[5px] flex flex-wrap items-center gap-1.5">
                        <template v-if="item.record.before">
                            <span v-for="id in item.record.before.owners" :key="`b${id}`" class="flex items-center gap-1">
                                <UserAvatar :userid="id" :size="18" />
                                <UserName :userid="id" />
                            </span>
                            <span v-if="item.record.before.owners.length === 0">{{ $L('无') }}</span>
                            <DooIcon :icon="ChevronRight" />
                        </template>
                        <span v-for="id in item.record.after.owners" :key="`a${id}`" class="flex items-center gap-1">
                            <UserAvatar :userid="id" :size="18" />
                            <UserName :userid="id" />
                        </span>
                        <span v-if="item.record.after.owners.length === 0">{{ $L('无') }}</span>
                    </div>
                    <div v-if="flowChanged(item)" class="mt-[5px] flex items-center gap-1">
                        {{ flowName(item.record.before?.flow_item_name) }}
                        <DooIcon :icon="ChevronRight" />
                        {{ flowName(item.record.after.flow_item_name) }}
                    </div>
                    <div v-for="(text, i) in stateChanges(item)" :key="i" class="mt-[5px]">{{ text }}</div>
                    <div v-if="item.record.note" class="mt-[9px] border-l-2 border-separator pl-2.5 whitespace-pre-wrap">{{ item.record.note }}</div>
                    <div class="mt-[5px] text-text-4">{{ timeText(item.created_at) }}</div>
                </div>
            </div>
        </div>
        <div v-if="loading && spinner" class="flex items-center py-3"><DooIcon :icon="LoaderCircle" class="animate-spin text-[22px] text-text-3" /></div>
        <div v-else-if="error" class="py-3 text-text-3 wrap-anywhere" :class="records.length === 0 && 'text-center'">
            <span>{{ error }}</span>
            <DooButton type="text" @click="load(true)">{{ $L('重试') }}</DooButton>
        </div>
        <div v-else-if="records.length === 0 && (!loading || !spinner)" class="flex min-h-24 items-center justify-center text-text-3">{{ $L('暂无流转记录') }}</div>
        <div v-if="hasMore && !loading" class="py-3 text-text-3">
            <DooButton type="text" @click="load(false)">{{ $L('加载更多') }}</DooButton>
        </div>

        <DooModal v-model:open="assignOpen" :title="$L('指派负责人')" :width="460" :closable="!saving">
            <DooForm v-if="options" label-position="top" class="p-1">
                <DooFormItem v-if="options.protected.length > 0" :label="$L('保留负责人')">
                    <div class="mt-[5px] flex flex-wrap items-center gap-1.5">
                        <span v-for="id in options.protected" :key="id" class="flex items-center gap-1">
                            <UserAvatar :userid="id" :size="24" />
                            <UserName :userid="id" />
                        </span>
                    </div>
                    <div class="mt-2 text-[13px] text-text-3">{{ $L('管理范围外，不可移除') }}</div>
                </DooFormItem>
                <DooFormItem :label="$L('负责人')">
                    <UserSelect
                        v-model="selected"
                        :users="selectableUsers"
                        :uncancelable="options.protected"
                        :multiple-max="MAX_OWNERS"
                        :disabled="saving"
                        :title="$L('选择任务负责人')"
                        avatar-name
                    />
                </DooFormItem>
                <DooFormItem :label="$L('指派留言')" :required="options.note_required">
                    <DooInput
                        v-model="note"
                        type="textarea"
                        :rows="4"
                        :maxlength="1000"
                        :disabled="saving"
                        :placeholder="options.note_required ? $L('必填') : $L('选填')"
                    />
                </DooFormItem>
                <div v-for="group in changes" :key="group.label" class="mt-[9px] flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span>{{ group.label }}:</span>
                    <span v-for="id in group.ids" :key="id" class="flex items-center gap-1">
                        <UserAvatar :userid="id" :size="18" />
                        <UserName :userid="id" />
                    </span>
                    <span v-if="group.ids.length === 0">{{ $L('无') }}</span>
                </div>
            </DooForm>
            <template #footer>
                <DooButton :disabled="saving" @click="assignOpen = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="saving" @click="submit">{{ $L('确定') }}</DooButton>
            </template>
        </DooModal>
    </div>
</template>
