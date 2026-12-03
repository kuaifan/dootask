<script setup lang="ts">
/**
 * 分享汇报到消息：先选会话 / 成员（最多 50 个，可选群组和机器人），确定后弹出确认分享（对象头像 + 汇报链接预览 + 附言）
 * 分享成功后写入消息、更新会话最后一条，打开最后一个会话
 *
 * <ReportShareModal v-model:open="show" :reports="selected" />
 */
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import ForwardTargets from '@/dialog/forward/ForwardTargets.vue'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {toast} from '@/ui/toast'
import {splitKeys, type SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import {shareReports} from './share'
import type {ReportItem} from './types'

const {reports} = defineProps<{
    reports: Pick<ReportItem, 'id' | 'title'>[]
}>()

const open = defineModel<boolean>('open', {default: false})

const MAX_TARGETS = 50

const targets = ref<SelectKey[]>([])
const confirmOpen = ref(false)
const leaveMessage = ref('')
const loading = ref(false)

watch(open, show => {
    if (show) {
        targets.value = []
    }
})

// 选好对象不关选择器，先确认；确认取消后还能回来改
function confirm(keys: SelectKey[]): false {
    targets.value = keys
    leaveMessage.value = ''
    confirmOpen.value = true
    return false
}

async function submit() {
    if (loading.value) {
        return
    }
    loading.value = true
    try {
        const {msg, dialogId} = await shareReports(reports.map(({id}) => id), splitKeys(targets.value), leaveMessage.value)
        toast.success(msg)
        confirmOpen.value = false
        open.value = false
        if (dialogId) {
            runCommand('dialog.open', dialogId)
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <UserSelectModal
        v-model:open="open"
        :title="$L('分享报告到消息')"
        :multiple-max="MAX_TARGETS"
        :show-select-all="false"
        show-dialog
        show-bot
        :before-submit="confirm"
    />
    <DooModal v-model:open="confirmOpen" :width="420" :title="$L('确认分享')">
        <ForwardTargets :targets="targets" class="-mt-2 pb-4" />

        <div class="mb-4 rounded-lg bg-fill p-3 text-text">
            <ol v-if="reports.length > 1" class="list-decimal pl-5">
                <li v-for="report in reports" :key="report.id" class="text-primary-text">%{{ report.title }}</li>
            </ol>
            <p v-else-if="reports[0]" class="text-primary-text">%{{ reports[0].title }}</p>
        </div>

        <DooInput
            v-model="leaveMessage"
            type="textarea"
            :rows="1"
            :autosize="{minRows: 1, maxRows: 3}"
            :maxlength="200000"
            :placeholder="$L('附言')"
            :disabled="loading"
            clearable
        />

        <template #footer>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('确定') }}({{ targets.length }})</DooButton>
        </template>
    </DooModal>
</template>
