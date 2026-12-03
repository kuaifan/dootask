<script setup lang="ts">
/**
 * 我的机器人（应用中心卡片打开的右侧抽屉，宽 720）
 * - 列表 users/bot/list：头像、名称、ID、清理时间、Webhook、Webhook 事件；操作开始聊天 / 修改 / 删除
 * - 删除要填备注原因（users/bot/delete）；添加 / 修改在 BotEditModal 里
 */
import {computed, onMounted, ref} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {MessagesSquare, Pencil, Plus, Trash2} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {WEBHOOK_EVENTS, webhookEventLabels, type SavedBot, type WebhookEvent} from '@/dialog/manage/profile'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import UserAvatar from '@/user/UserAvatar.vue'
import BotEditModal from './BotEditModal.vue'

const bots = ref<SavedBot[]>([])
const loading = ref(false)
const editOpen = ref(false)
const editing = ref<SavedBot | null>(null)
const fullscreen = useMediaQuery('(width < 768px)')
const eventLabels = computed(webhookEventLabels)

function normalize(bot: SavedBot): SavedBot {
    const events = Array.isArray(bot.webhook_events) ? bot.webhook_events : []
    return {...bot, webhook_events: [...new Set(events.filter((item): item is WebhookEvent => WEBHOOK_EVENTS.includes(item)))]}
}

function eventsText(bot: SavedBot): string {
    return bot.webhook_events.map(event => eventLabels.value[event]).join('、') || '-'
}

async function load() {
    loading.value = true
    try {
        const {data} = await get<{list?: SavedBot[]}>('users/bot/list')
        bots.value = (data.list ?? []).map(normalize)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

onMounted(load)

function edit(bot: SavedBot | null) {
    editing.value = bot
    editOpen.value = true
}

function onSaved(bot: SavedBot) {
    const next = normalize(bot)
    const index = bots.value.findIndex(item => item.id === next.id)
    if (index > -1) {
        bots.value.splice(index, 1, next)
    } else {
        bots.value.unshift(next)
    }
}

function remove(bot: SavedBot) {
    void dialog.input({
        title: $L('删除机器人：(*)', bot.name),
        placeholder: $L('请输入备注原因'),
        okText: $L('删除'),
        okType: 'danger',
        onOk: remark => {
            if (!remark.trim()) {
                return $L('请输入备注原因')
            }
            return get('users/bot/delete', {id: bot.id, remark}).then(({msg}) => {
                bots.value = bots.value.filter(item => item.id !== bot.id)
                return msg
            })
        },
    })
}
</script>

<template>
    <div class="absolute inset-0 flex flex-col">
        <div class="flex shrink-0 items-center justify-between gap-4 pl-5" :class="fullscreen ? 'h-14 pr-14' : 'h-16 pr-16'">
            <div class="text-[20px] leading-none font-medium text-text">{{ $L('我的机器人') }}</div>
            <DooButton type="primary" plain :icon="Plus" @click="edit(null)"><template v-if="!fullscreen">{{ $L('添加机器人') }}</template></DooButton>
        </div>
        <div class="min-h-0 flex-1 overflow-auto px-5 pb-5">
            <div v-if="bots.length === 0" class="flex h-full items-center justify-center text-text-3">
                <DooSpin v-if="loading" />
                <span v-else>{{ $L('您没有创建机器人') }}</span>
            </div>
            <ul v-else>
                <li v-for="bot in bots" :key="bot.id" class="flex gap-4 border-b border-separator py-4 last:border-b-0">
                    <UserAvatar class="shrink-0 self-start" :userid="bot.id" :size="52" :dot="false" />
                    <div class="min-w-0 flex-1">
                        <h4 class="text-[15px] font-medium text-text select-text">{{ bot.name }}</h4>
                        <div class="mt-1.5 space-y-1 text-[13px] text-text-2 select-text *:break-all">
                            <p><span class="pr-1 text-text-3">ID:</span>{{ bot.id }}</p>
                            <p><span class="pr-1 text-text-3">{{ $L('清理时间') }}:</span>{{ bot.clear_day }}</p>
                            <p><span class="pr-1 text-text-3">Webhook:</span>{{ bot.webhook_url || '-' }}</p>
                            <p><span class="pr-1 text-text-3">{{ $L('Webhook事件') }}:</span>{{ eventsText(bot) }}</p>
                        </div>
                        <div class="mt-3 flex flex-wrap gap-2">
                            <DooButton :icon="MessagesSquare" @click="runCommand('dialog.openUser', bot.id)">{{ $L('开始聊天') }}</DooButton>
                            <DooButton :icon="Pencil" @click="edit(bot)">{{ $L('修改') }}</DooButton>
                            <DooButton :icon="Trash2" @click="remove(bot)">{{ $L('删除') }}</DooButton>
                        </div>
                    </div>
                </li>
            </ul>
        </div>
        <BotEditModal v-model:open="editOpen" :bot="editing" @saved="onSaved" />
    </div>
</template>
