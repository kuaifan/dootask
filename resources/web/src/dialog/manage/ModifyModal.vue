<script setup lang="ts">
/**
 * 修改资料：群组（头像、群名）/ 单聊机器人（头像、名称，主人另有消息保留天数、Webhook 地址和事件）
 * - 群名只有个人群可改（全员群系统管理员可改），其他群显示为不可编辑并提示
 * - 系统机器人顶部红色提示"正在修改系统机器人"
 * - 机器人设置拉取中保存按钮转圈
 */
import {computed, ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import ImageUpload from '@/upload/ImageUpload.vue'
import type {ImageValue} from '@/upload/image'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import type {Dialog} from '../types'
import {canEditGroupName, imageOf, loadBotInfo, saveBot, saveGroup, WEBHOOK_EVENTS, type WebhookEvent, webhookEventLabels} from './profile'

const {dialog} = defineProps<{
    dialog: Dialog
}>()

const open = defineModel<boolean>('open', {default: false})

const user = useUserStore()
const basic = useUserBasicStore()

const avatar = ref<ImageValue[]>([])
const name = ref('')
const clearDay = ref<string | number>('')
const webhookUrl = ref('')
const webhookEvents = ref<WebhookEvent[]>([])
const systemName = ref('')
const loading = ref(0)

/** 单聊机器人的 ID（群组为 0） */
const botId = computed(() => dialog.type === 'user' ? dialog.dialog_user?.userid ?? 0 : 0)
/** 是机器人的主人：可改消息保留、Webhook */
const botOwner = computed(() => botId.value > 0 && dialog.bot === user.userId)
const canEditName = computed(() => botId.value > 0 || canEditGroupName(dialog, user.isAdmin))
const eventLabels = computed(webhookEventLabels)

watch(open, show => {
    if (!show) {
        return
    }
    systemName.value = ''
    if (botId.value === 0) {
        avatar.value = imageOf(dialog.avatar)
        name.value = dialog.name ?? ''
        return
    }
    const info = basic.request(botId.value)
    avatar.value = imageOf(info?.userimg)
    name.value = info?.nickname ?? dialog.name ?? ''
    clearDay.value = ''
    webhookUrl.value = ''
    webhookEvents.value = []
    void loadBot(botId.value)
})

async function loadBot(id: number) {
    loading.value++
    try {
        const info = await loadBotInfo(id)
        clearDay.value = info.clear_day
        webhookUrl.value = info.webhook_url
        webhookEvents.value = info.webhook_events
        systemName.value = info.system_name
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

async function submit() {
    loading.value++
    try {
        if (botId.value === 0) {
            toast.success(await saveGroup(dialog, avatar.value, name.value.trim()))
        } else {
            const settings = botOwner.value
                ? {clear_day: Number(clearDay.value) || 0, webhook_url: webhookUrl.value.trim(), webhook_events: webhookEvents.value}
                : undefined
            toast.success((await saveBot(dialog.id, botId.value, avatar.value, name.value.trim(), settings)).msg)
        }
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('修改资料')">
        <DooAlert v-if="systemName" type="danger" class="mb-[18px]">{{ $L('正在修改系统机器人：(*)', systemName) }}</DooAlert>
        <DooForm @submit="submit">
            <DooFormItem :label="$L('头像')">
                <ImageUpload v-model="avatar" :width="512" :height="512" whcut="cover" />
            </DooFormItem>
            <DooFormItem :label="$L('名称')">
                <DooInput v-model="name" :maxlength="20" :disabled="!canEditName" />
                <div v-if="!canEditName" class="py-[5px] leading-5.5 text-text-3">{{ $L('仅个人群组可修改名称') }}</div>
            </DooFormItem>
            <template v-if="botOwner">
                <DooFormItem :label="$L('消息保留')">
                    <DooInput v-model="clearDay" type="number" :maxlength="3">
                        <template #append>{{ $L('[day_unit].天') }}</template>
                    </DooInput>
                </DooFormItem>
                <DooFormItem label="Webhook">
                    <DooInput v-model="webhookUrl" :maxlength="255" />
                </DooFormItem>
                <DooFormItem :label="$L('Webhook事件')">
                    <DooCheckboxGroup v-model="webhookEvents">
                        <DooCheckbox v-for="event in WEBHOOK_EVENTS" :key="event" :value="event">{{ eventLabels[event] }}</DooCheckbox>
                    </DooCheckboxGroup>
                </DooFormItem>
            </template>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading > 0" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
