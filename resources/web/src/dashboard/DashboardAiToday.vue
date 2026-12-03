<script setup lang="ts">
/**
 * 个人视角顶部的「AI 今日」卡：今天晨间简报的要点
 * - 已发：要点 + 逾期 / 到期 / @我 / 待办数，「去处理」定位到 AI 助手私聊里那条简报
 * - 今天没事：一行提示；简报关着：介绍 + 「开启晨间简报」（暂停了全部的一并恢复）
 * - 收起后当天不再出现；没装 AI、没开主动消息、非工作日、简报还没发时不显示
 */
import {computed, onMounted, ref, watch} from 'vue'
import {Sparkles, X} from 'lucide-vue-next'
import {loadProactiveToday, toggleProactive, type ProactiveToday} from '@/ai/proactive'
import {toastApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {toast} from '@/ui/toast'
import type {Dayjs} from '@/utils/dayjs'
import {closeAiToday, dashboardPrefs} from './preferences'

const {now} = defineProps<{
    now: Dayjs
}>()

const today = ref<ProactiveToday>({state: 'hidden'})
const enabling = ref(false)

async function load() {
    try {
        today.value = await loadProactiveToday()
    } catch {
        today.value = {state: 'hidden'}
    }
}

onMounted(load)
watch(() => now.format('YYYY-MM-DD HH'), load)

const visible = computed(() => today.value.state !== 'hidden' && !dashboardPrefs.aiTodayClosed)

const chips = computed(() => {
    const counts = today.value.counts
    if (!counts) {
        return []
    }
    return [
        {text: $L('逾期(*)', counts.overdue), show: counts.overdue > 0, tone: 'text-danger'},
        {text: $L('今天到期(*)', counts.tasks - counts.overdue), show: counts.tasks - counts.overdue > 0, tone: 'text-warning-text'},
        {text: $L('@我(*)', counts.mentions), show: counts.mentions > 0, tone: 'text-primary'},
        {text: $L('待办(*)', counts.todos), show: counts.todos > 0, tone: 'text-text-2'},
    ].filter(chip => chip.show)
})

function locate() {
    const {dialog_id: dialogId, msg_id: msgId} = today.value
    if (dialogId && msgId) {
        runCommand('dialog.locate', {dialogId, msgId})
    }
}

async function enable() {
    enabling.value = true
    try {
        const state = await toggleProactive('morning_brief', true)
        if (state.paused) {
            await toggleProactive('all', true)
        }
        toast.success($L('已开启，工作日早上 9 点会收到晨间简报'))
        await load()
    } catch (error) {
        toastApiError(error)
    } finally {
        enabling.value = false
    }
}
</script>

<template>
    <section
        v-if="visible"
        class="flex items-start gap-3 rounded-xl bg-dashboard-fill"
        :class="windowState.portrait ? 'px-3.5 py-3' : 'px-6 py-4'"
    >
        <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
            <DooIcon :icon="Sparkles" class="text-[16px]" />
        </span>
        <div class="min-w-0 flex-1">
            <div class="text-xs text-text-3">{{ $L('AI 今日') }}</div>
            <template v-if="today.state === 'sent'">
                <div class="mt-1 text-sm font-medium text-text">{{ today.headline }}</div>
                <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span v-for="chip in chips" :key="chip.text" :class="chip.tone">{{ chip.text }}</span>
                    <DooButton size="small" type="primary" class="ml-auto translate-x-8" @click="locate">{{ $L('去处理') }}</DooButton>
                </div>
            </template>
            <div v-else-if="today.state === 'empty'" class="mt-1 text-sm text-text">{{ $L('今天没有需要特别注意的事') }}</div>
            <template v-else>
                <div class="mt-1 text-sm text-text-2">{{ $L('每个工作日早上，AI 助手把今天到期的任务、@你的消息和没完成的待办整理好私聊发给你。') }}</div>
                <div class="mt-2 flex justify-end">
                    <DooButton size="small" type="primary" :loading="enabling" @click="enable">{{ $L('开启晨间简报') }}</DooButton>
                </div>
            </template>
        </div>
        <button type="button" class="-mt-1 -mr-2 flex size-7 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-fill-hover" :title="$L('今天不再显示')" @click="closeAiToday">
            <DooIcon :icon="X" />
        </button>
    </section>
</template>
