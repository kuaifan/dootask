<script setup lang="ts">
/**
 * 发送任务：先选发送对象（最多 50 个，可选群组和机器人），确定后弹出确认发送（对象头像 + 附言）；发送成功后两层一起关
 *
 * <SendTaskModal v-model:open="show" :task-id="task.id" />
 */
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {isGroupKey, splitKeys, type SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import {sendTask} from './actions'

const {taskId} = defineProps<{
    taskId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const MAX_TARGETS = 50

const dialogStore = useDialogStore()

const targets = ref<SelectKey[]>([])
const confirmOpen = ref(false)
const leaveMessage = ref('')
const loading = ref(false)

const groupOf = (key: `d:${number}`) => dialogStore.find(Number(key.slice(2)))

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
        toast.success(await sendTask(taskId, splitKeys(targets.value), leaveMessage.value))
        confirmOpen.value = false
        open.value = false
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
        :title="$L('发送任务')"
        :multiple-max="MAX_TARGETS"
        :show-select-all="false"
        show-dialog
        show-bot
        :before-submit="confirm"
    />
    <DooModal v-model:open="confirmOpen" :width="420" :title="$L('确认发送')">
        <div class="-mt-2 flex items-center gap-1.5 overflow-x-auto pb-4 [scrollbar-width:none]">
            <div v-for="key in targets" :key="key" class="flex min-w-0 shrink-0 items-center gap-[5px]">
                <template v-if="isGroupKey(key)">
                    <DialogAvatar :avatar="groupOf(key)?.avatar" :group-type="groupOf(key)?.group_type" :size="32" />
                    <span v-if="targets.length === 1" class="truncate">{{ groupOf(key)?.name }}</span>
                </template>
                <template v-else>
                    <UserAvatar :userid="key" :size="32" />
                    <UserName v-if="targets.length === 1" :userid="key" class="truncate" />
                </template>
            </div>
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
