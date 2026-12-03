<script setup lang="ts">
/**
 * 讨论入口栏（像输入框的一条）：点按进入任务讨论的会话页（还没有讨论时先创建），右侧为消息数
 * - 窄屏任务页底部：发消息、图片、语音、草稿都在会话页里，本栏只是入口；底部留出安全区
 * - inline：放在任务弹窗详情下方「讨论」页签里（还没有讨论、没展开过右栏时），点按改为展开右侧讨论栏
 * - 窄屏任务页、独立窗口竖着拉窄时在页面底部
 */
import {computed} from 'vue'
import {LoaderCircle, MessageCircle} from 'lucide-vue-next'
import {$L} from '@/i18n'
import type {Task} from '../types'
import {expandDiscussionColumn, useOpenDiscussion} from './discussion'

const {task, inline = false} = defineProps<{
    task: Task
    /** 放在任务弹窗详情下方的「讨论」页签里（不是页面底部） */
    inline?: boolean
}>()

const {opening, open} = useOpenDiscussion(() => task)

function onClick() {
    if (inline) {
        expandDiscussionColumn(task.id)
    } else {
        void open()
    }
}
const count = computed(() => {
    const num = task.msg_num ?? 0
    return num > 999 ? '999+' : num > 0 ? String(num) : ''
})
</script>

<template>
    <div :class="!inline && 'shrink-0 border-t border-separator bg-surface px-4 pt-2 pb-[calc(var(--safe-bottom)+8px)]'">
        <button
            type="button"
            :aria-label="$L('讨论')"
            class="flex h-10 w-full cursor-pointer items-center gap-2 rounded-full bg-fill pr-3 pl-4 active:bg-fill-pressed"
            @click="onClick"
        >
            <span class="min-w-0 flex-1 truncate text-left text-[15px] text-text-3">{{ $L('输入消息...') }}</span>
            <DooIcon :icon="opening ? LoaderCircle : MessageCircle" class="text-[20px] text-text-2" :class="{'animate-spin': opening}" />
            <span v-if="count && !opening" class="text-[13px] text-text-2">{{ count }}</span>
        </button>
    </div>
</template>
