<script setup lang="ts">
/**
 * 浮窗的历史分段菜单（就是和 AI 助手私聊里的分段）：打开时拉取最近 50 段
 * - 每项：标题（当前分段高亮）、未读红点、最后活动时间；点分段切过去；右侧 × 删除，点一下变成 ✓ 再点才删（3 秒或移开后复原）
 * - 删除会连私聊里的消息一起删；末尾"清空历史记录"二次确认后全部删除
 * - 和 AI 助手的私聊还有未读（浮窗看过的分段会记为已读，剩下的就是别的分段）时按钮右上角显示红点
 */
import {computed, onScopeDispose, ref, watch} from 'vue'
import {Check, Clock, Trash2, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import DooDropdown from '@/ui/DooDropdown.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {useDialogStore} from '@/dialog/store'
import type {DropdownEntry, DropdownOption} from '@/ui/dropdown'
import {useAiAgent} from './agent'
import {formatSessionTime} from './time'

const CLEAR = 'clear'
const CONFIRM_RESET = 3000

const agent = useAiAgent()
const dialogStore = useDialogStore()
const open = ref(false)
const confirmId = ref(0)
let confirmTimer: ReturnType<typeof setTimeout> | undefined

const items = computed<DropdownEntry[]>(() => {
    const list = agent.historyList
    if (list.length === 0) {
        return [{label: agent.historyLoading ? $L('加载中...') : $L('暂无历史会话'), disabled: true}]
    }
    return [
        ...list.map(item => ({label: item.title || $L('新会话'), command: item.id})),
        {label: $L('清空历史记录'), icon: Trash2, command: CLEAR, danger: true, divided: true},
    ]
})

const timeOf = computed(() => new Map(agent.historyList.map(item => [item.id, formatSessionTime(item.last_at || item.created_at || '')])))
const unreadOf = computed(() => new Map(agent.historyList.map(item => [item.id, item.unread])))
const hasUnread = computed(() => (dialogStore.find(agent.dialogId)?.unread ?? 0) > 0)

watch(open, value => {
    if (value) {
        void agent.fetchHistory()
    } else {
        resetConfirm()
    }
})

function resetConfirm() {
    clearTimeout(confirmTimer)
    confirmId.value = 0
}

onScopeDispose(resetConfirm)

function remove(id: number) {
    if (confirmId.value !== id) {
        resetConfirm()
        confirmId.value = id
        confirmTimer = setTimeout(resetConfirm, CONFIRM_RESET)
        return
    }
    resetConfirm()
    void agent.deleteSession(id)
}

function onCommand(command: DropdownOption['command']) {
    if (command === CLEAR) {
        void dialog.confirm({
            title: $L('清空历史记录'),
            content: $L('确定要清空所有历史会话吗？和 AI 助手私聊里的这些消息也会一起删除。'),
            okType: 'danger',
            onOk: () => agent.deleteSession(0),
        })
    } else if (typeof command === 'number' && command !== agent.thread?.id) {
        void agent.loadThread(command)
    }
}
</script>

<template>
    <DooDropdown v-model:open="open" :items="items" placement="bottom-end" :width="280" :max-height="360" @command="onCommand">
        <button
            type="button"
            class="relative flex size-7 cursor-pointer items-center justify-center rounded-md text-[18px] text-text-3 transition-colors hover:bg-fill hover:text-text-2"
            :aria-label="$L('历史会话')"
            :title="$L('历史会话')"
        >
            <DooIcon :icon="Clock" />
            <span v-if="hasUnread" class="absolute top-1 right-1 size-1.5 rounded-full bg-danger" />
        </button>
        <template #item="{item}">
            <template v-if="typeof item.command === 'number'">
                <span class="min-w-0 flex-1 truncate" :class="item.command === agent.thread?.id && 'font-medium text-primary-text'" :title="item.label">{{ item.label }}</span>
                <span v-if="unreadOf.get(item.command)" class="size-1.5 shrink-0 rounded-full bg-danger" :aria-label="$L('未读')" />
                <span class="shrink-0 text-xs text-text-3">{{ timeOf.get(item.command) }}</span>
                <button
                    type="button"
                    class="-mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-fill-hover"
                    :class="confirmId === item.command ? 'text-danger-text' : 'text-text-3 hover:text-text-2'"
                    :aria-label="confirmId === item.command ? $L('确认删除') : $L('删除')"
                    :title="confirmId === item.command ? $L('确认删除') : $L('删除')"
                    @mouseleave="confirmId === item.command && resetConfirm()"
                    @click.stop="remove(item.command)"
                >
                    <DooIcon :icon="confirmId === item.command ? Check : X" />
                </button>
            </template>
        </template>
    </DooDropdown>
</template>
