<script setup lang="ts">
/**
 * 发送文件到会话：先选发送对象（最多 50 个，可选群组和机器人），确定后弹出确认发送（可附言）；成功后两层一起关
 *
 * <FileSender v-model:open="show" :file="file" />
 */
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import ForwardTargets from '@/dialog/forward/ForwardTargets.vue'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {splitKeys, type SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import FileIcon from './FileIcon.vue'
import {fileFullName} from './list'
import {sendFile} from './operations'
import type {FileItem} from './store'

const MAX_TARGETS = 50

const {file} = defineProps<{
    file: FileItem | null
}>()

const open = defineModel<boolean>('open', {default: false})

const targets = ref<SelectKey[]>([])
const confirmOpen = ref(false)
const leaveMessage = ref('')
const sending = ref(false)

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
    if (!file || sending.value) {
        return
    }
    sending.value = true
    try {
        toast.success(await sendFile(file.id, splitKeys(targets.value), leaveMessage.value))
        confirmOpen.value = false
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        sending.value = false
    }
}
</script>

<template>
    <UserSelectModal
        v-model:open="open"
        :title="$L('发送文件')"
        :multiple-max="MAX_TARGETS"
        :show-select-all="false"
        show-dialog
        show-bot
        :before-submit="confirm"
    />
    <DooModal v-model:open="confirmOpen" :width="420" :title="$L('确认发送')">
        <ForwardTargets :targets="targets" class="-mt-2 pb-4" />
        <div v-if="file" class="mb-4 flex items-center gap-2 rounded-lg bg-fill p-2">
            <FileIcon :type="file.type" class="size-8 shrink-0" />
            <span class="truncate">{{ fileFullName(file) }}</span>
        </div>
        <DooInput
            v-model="leaveMessage"
            type="textarea"
            :rows="1"
            :autosize="{minRows: 1, maxRows: 3}"
            :maxlength="200000"
            :placeholder="$L('附言')"
            :disabled="sending"
            clearable
        />
        <template #footer>
            <DooButton type="primary" :loading="sending" @click="submit">{{ $L('确定') }}({{ targets.length }})</DooButton>
        </template>
    </DooModal>
</template>
