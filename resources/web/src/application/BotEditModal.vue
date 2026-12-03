<script setup lang="ts">
/**
 * 添加 / 修改机器人（我的机器人抽屉里用）
 * - 字段：头像、名称、消息保留天数、Webhook 地址和事件（名称必填由服务端校验）
 * - 修改系统机器人时顶部红色提示
 */
import {computed, ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {imageOf, saveBot, WEBHOOK_EVENTS, webhookEventLabels, type SavedBot, type WebhookEvent} from '@/dialog/manage/profile'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import ImageUpload from '@/upload/ImageUpload.vue'
import type {ImageValue} from '@/upload/image'

const {bot} = defineProps<{
    /** 为空表示添加 */
    bot: SavedBot | null
}>()

const emit = defineEmits<{
    saved: [bot: SavedBot]
}>()

const open = defineModel<boolean>('open', {default: false})

const avatar = ref<ImageValue[]>([])
const name = ref('')
const clearDay = ref<string | number>('')
const webhookUrl = ref('')
const webhookEvents = ref<WebhookEvent[]>([])
const loading = ref(false)
const eventLabels = computed(webhookEventLabels)

watch(open, show => {
    if (!show) {
        return
    }
    avatar.value = imageOf(bot?.avatar)
    name.value = bot?.name ?? ''
    clearDay.value = bot?.clear_day ?? ''
    webhookUrl.value = bot?.webhook_url ?? ''
    webhookEvents.value = [...bot?.webhook_events ?? []]
})

async function submit() {
    loading.value = true
    try {
        const {bot: saved, msg} = await saveBot(0, bot?.id ?? 0, avatar.value, name.value.trim(), {
            clear_day: Number(clearDay.value) || 0,
            webhook_url: webhookUrl.value.trim(),
            webhook_events: webhookEvents.value,
        })
        toast.success(msg)
        emit('saved', saved)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="bot ? $L('修改机器人') : $L('添加机器人')">
        <DooAlert v-if="bot?.system_name" type="danger" class="mb-[18px]">{{ $L('正在修改系统机器人：(*)', bot.system_name) }}</DooAlert>
        <DooForm @submit="submit">
            <DooFormItem :label="$L('头像')">
                <ImageUpload v-model="avatar" :width="512" :height="512" whcut="cover" />
            </DooFormItem>
            <DooFormItem :label="$L('机器人名称')">
                <DooInput v-model="name" :maxlength="20" :placeholder="$L('机器人名称')" />
            </DooFormItem>
            <DooFormItem :label="$L('消息保留')">
                <DooInput v-model="clearDay" type="number" :maxlength="3" :placeholder="$L('默认：90天')">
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
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
