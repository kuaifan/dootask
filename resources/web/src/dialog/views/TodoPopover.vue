<script setup lang="ts">
/**
 * 气泡底部的待办图标：已完成为主色，筛选待办时我还没完成的为警告色
 * - 点开先拉成员（dialog/msg/todolist），弹层两列"完成 / 待办"；窄屏（≤ 500）改为两个标签页
 * - 未完成的成员可设提醒时间（可清除，清除前确认）
 * - 自己的待办：点对勾后变成"完成"按钮，3 秒内再点才提交（防误触）；桌面鼠标划过那一行才挤出对勾
 * - "添加"：关掉弹层打开选择会员（已有待办的人默认选中），确定后按选中的人重新设待办
 */
import {computed, ref} from 'vue'
import {AlarmClock, CircleCheck, ClipboardCheck, ClipboardList, Clock, LoaderCircle} from 'lucide-vue-next'
import {alertApiError, toastApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {dayjs} from '@/utils/dayjs'
import {doneTodo, loadTodoMembers, setTodoRemind, submitTodo, type TodoMember} from '../todo'
import type {DialogMessage} from '../types'

const {message, self, mine} = defineProps<{
    message: DialogMessage
    self: boolean
    /** 我还没完成（筛选待办时） */
    mine: boolean
}>()

const ARM_TIMEOUT = 3000

const user = useUserStore()
const open = ref(false)
const loading = ref(false)
const members = ref<TodoMember[]>([])
const tab = ref<'undone' | 'done'>('undone')
const narrow = computed(() => windowState.width <= 500)
const done = computed(() => members.value.filter(item => item.done_at))
const undone = computed(() => members.value.filter(item => !item.done_at))

/** 正在设提醒的成员，以及选择器里的值 */
const reminding = ref(0)
const remindValue = ref('')
/** 点了对勾、等确认的待办 */
const armed = ref(0)
const busy = ref(new Set<number>())
let armTimer: ReturnType<typeof setTimeout> | undefined

const addOpen = ref(false)
const addValue = ref<SelectKey[]>([])

async function toggle() {
    if (loading.value) {
        return
    }
    if (open.value) {
        open.value = false
        return
    }
    loading.value = true
    try {
        members.value = await loadTodoMembers(message.id)
    } catch (error) {
        console.warn('[dialog]', error)
        members.value = []
    } finally {
        loading.value = false
    }
    tab.value = 'undone'
    open.value = true
}

function startRemind(item: TodoMember) {
    remindValue.value = item.remind_at ?? ''
    reminding.value = item.userid
}

async function saveRemind(item: TodoMember, value: string) {
    reminding.value = 0
    if (busy.value.has(item.id)) {
        return
    }
    busy.value.add(item.id)
    try {
        const {remindAt, msg} = await setTodoRemind(message.id, item.userid, value)
        item.remind_at = remindAt
        toast.success(msg)
    } catch (error) {
        toastApiError(error)
    } finally {
        busy.value.delete(item.id)
    }
}

function clearRemind(item: TodoMember) {
    reminding.value = 0
    if (!item.remind_at) {
        return
    }
    void dialog.confirm({
        okType: 'danger',
        title: $L('取消提醒'),
        content: $L('确定取消该成员的提醒时间吗？'),
        onOk: () => saveRemind(item, ''),
    })
}

function arm(item: TodoMember) {
    armed.value = item.id
    clearTimeout(armTimer)
    armTimer = setTimeout(() => armed.value = 0, ARM_TIMEOUT)
}

function startAdd() {
    open.value = false
    addValue.value = members.value.map(item => item.userid)
    addOpen.value = true
}

async function submitAdd(keys: SelectKey[]): Promise<boolean> {
    try {
        const msg = await submitTodo({msg_id: message.id, type: 'user', userids: keys.filter((key): key is number => !isGroupKey(key))})
        if (msg === null) {
            return false
        }
        toast.success(msg)
        return true
    } catch (error) {
        alertApiError(error)
        return false
    }
}

async function finish(item: TodoMember) {
    clearTimeout(armTimer)
    armed.value = 0
    busy.value.add(item.id)
    try {
        item.done_at = await doneTodo(message.dialog_id, item.id)
    } catch (error) {
        alertApiError(error)
    } finally {
        busy.value.delete(item.id)
    }
}
</script>

<template>
    <DooPopover v-model:open="open" trigger="manual" :placement="self ? 'bottom-end' : 'bottom-start'">
        <button
            type="button"
            class="mr-1.5 flex cursor-pointer items-center text-[13px]"
            :class="{'text-primary': message.todo_done, 'text-warning-text': mine}"
            :aria-label="$L('待办')"
            @click.stop="toggle"
        >
            <DooIcon :icon="loading ? LoaderCircle : ClipboardCheck" :class="{'animate-spin-slow': loading}" />
        </button>
        <template #content>
            <div class="max-w-[90vw] p-3" :class="narrow ? 'w-[300px] pt-0' : 'flex w-[460px]'">
                <div v-if="narrow" class="mb-4 -mx-3 flex items-center border-b border-separator">
                    <button
                        v-for="item in (['undone', 'done'] as const)"
                        :key="item"
                        type="button"
                        class="relative cursor-pointer px-3 py-[11px] text-[14px] whitespace-nowrap"
                        :class="tab === item ? 'font-semibold text-info after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-sm after:bg-info' : 'text-text-3'"
                        @click="tab = item"
                    >
                        {{ item === 'undone' ? $L('待办') : $L('完成') }} <em class="text-[13px] not-italic">{{ (item === 'undone' ? undone : done).length }}</em>
                    </button>
                    <DooButton v-if="tab === 'undone'" type="primary" size="small" class="mr-3 ml-auto" @click="startAdd">{{ $L('添加') }}</DooButton>
                </div>
                <DooScrollbar v-if="!narrow || tab === 'done'" class="max-h-[300px] min-w-0 flex-1">
                    <div v-if="!narrow" class="sticky top-0 z-10 flex items-center bg-surface-overlay pb-3 text-[14px] text-text">
                        <em class="pr-1.5 text-[18px] font-semibold not-italic">{{ done.length }}</em>{{ $L('完成') }}
                    </div>
                    <ul v-if="done.length">
                        <li v-for="item in done" :key="item.id" class="flex min-h-[26px] items-center gap-1.5 pb-3 text-[14px] text-text">
                            <UserAvatar :userid="item.userid" :size="26" />
                            <UserName :userid="item.userid" class="min-w-0 flex-1 truncate" />
                        </li>
                    </ul>
                    <div v-else class="flex flex-col items-center justify-center py-5 text-text-4">
                        <DooIcon :icon="CircleCheck" class="text-[32px]" />
                        <p class="mt-1.5 text-[12px]">{{ $L('暂无完成') }}</p>
                    </div>
                </DooScrollbar>
                <div v-if="!narrow" class="mx-3 w-px shrink-0 bg-separator" />
                <DooScrollbar v-if="!narrow || tab === 'undone'" class="max-h-[300px] min-w-0 flex-1">
                    <div v-if="!narrow" class="sticky top-0 z-10 flex items-center bg-surface-overlay pb-3 text-[14px] text-text">
                        <em class="pr-1.5 text-[18px] font-semibold not-italic">{{ undone.length }}</em>{{ $L('待办') }}
                        <DooButton type="primary" size="small" class="ml-auto" @click="startAdd">{{ $L('添加') }}</DooButton>
                    </div>
                    <ul v-if="undone.length">
                        <li v-for="item in undone" :key="item.id" class="flex min-h-[26px] items-center gap-1.5 pb-3 text-[14px] text-text">
                            <UserAvatar :userid="item.userid" :size="26" />
                            <UserName :userid="item.userid" class="min-w-0 flex-1 truncate" />
                            <DooDatePicker
                                :open="reminding === item.userid"
                                :model-value="reminding === item.userid ? remindValue : item.remind_at ?? ''"
                                type="datetime"
                                value-format="YYYY-MM-DD HH:mm:ss"
                                @update:model-value="value => remindValue = String(value ?? '')"
                                @update:open="value => value ? startRemind(item) : reminding === item.userid && (reminding = 0)"
                                @ok="saveRemind(item, remindValue)"
                                @clear="clearRemind(item)"
                            >
                                <button type="button" class="ml-2 flex shrink-0 cursor-pointer items-center gap-[3px] text-[12px] whitespace-nowrap" :class="item.remind_at ? 'text-text-2' : 'text-text-3'" :aria-label="$L('提醒时间')">
                                    <DooIcon :icon="item.remind_at ? AlarmClock : Clock" class="text-[16px]" />
                                    <template v-if="item.remind_at">{{ dayjs(item.remind_at).format('MM-DD HH:mm') }}</template>
                                </button>
                            </DooDatePicker>
                            <span v-if="item.userid === user.userId" class="todo-done flex shrink-0 justify-end overflow-hidden" :class="{active: armed === item.id || busy.has(item.id)}">
                                <DooIcon v-if="busy.has(item.id)" :icon="LoaderCircle" class="mx-0.5 animate-spin-slow text-[16px] text-primary" />
                                <!-- 「完成」叠在对勾上：宽度从对勾展开到「完成」，两者交叉淡入淡出；高度固定，不撑高这一行 -->
                                <span v-else class="relative flex h-6 items-center justify-end overflow-hidden transition-[max-width] duration-200" :class="armed === item.id ? 'max-w-20' : 'max-w-5'">
                                    <button
                                        type="button"
                                        class="absolute right-0 flex cursor-pointer text-[18px] text-primary transition-opacity"
                                        :class="{'pointer-events-none opacity-0': armed === item.id}"
                                        :aria-label="$L('完成')"
                                        @click="arm(item)"
                                    >
                                        <DooIcon :icon="CircleCheck" />
                                    </button>
                                    <DooButton
                                        type="primary"
                                        size="small"
                                        class="h-6! shrink-0 rounded-xl! transition-opacity"
                                        :class="{'pointer-events-none opacity-0': armed !== item.id}"
                                        :tabindex="armed === item.id ? 0 : -1"
                                        @click="finish(item)"
                                    >
                                        {{ $L('完成') }}
                                    </DooButton>
                                </span>
                            </span>
                        </li>
                    </ul>
                    <div v-else class="flex flex-col items-center justify-center py-5 text-text-4">
                        <DooIcon :icon="ClipboardList" class="text-[32px]" />
                        <p class="mt-1.5 text-[12px]">{{ $L('暂无待办') }}</p>
                    </div>
                </DooScrollbar>
            </div>
        </template>
    </DooPopover>
    <UserSelectModal
        v-model:open="addOpen"
        v-model:value="addValue"
        :dialog-id="message.dialog_id"
        :title="$L('选择指定成员')"
        :before-submit="submitAdd"
    />
</template>

<style scoped>
/* 对勾在右边，挤出来时把提醒时间推开 */
.todo-done {
    max-width: 120px;
    margin-left: 4px;
    transition: max-width 0.2s, margin-left 0.2s;
}

@media (pointer: fine) {
    li:not(:hover) > .todo-done:not(.active) {
        max-width: 0;
        margin-left: 0;
    }
}
</style>
