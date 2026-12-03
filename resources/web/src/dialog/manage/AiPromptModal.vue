<script setup lang="ts">
/**
 * 修改 AI 机器人在这个会话里的提示词（dialog/config，type ai_prompt），打开时拉当前值，拉取中保存按钮转圈
 */
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {loadAiPrompt, saveAiPrompt} from './profile'

const {dialogId} = defineProps<{
    dialogId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const value = ref('')
const loading = ref(0)

watch(open, async show => {
    if (!show) {
        return
    }
    value.value = ''
    loading.value++
    try {
        value.value = await loadAiPrompt(dialogId)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
})

async function submit() {
    loading.value++
    try {
        toast.success(await saveAiPrompt(dialogId, value.value))
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('修改提示词')">
        <DooInput
            v-model="value"
            type="textarea"
            :autosize="{minRows: 3, maxRows: 5}"
            :maxlength="20000"
            show-count
            :placeholder="$L('例如：你是一个人开发的AI助手')"
        />
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading > 0" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
