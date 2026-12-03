<script setup lang="ts">
/**
 * 转让群主：选一个人（不能选自己）后 dialog/group/transfer，成功后本地改群主（见 members.ts）
 */
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import type {Dialog} from '../types'
import {transferOwner} from './members'

const {dialog} = defineProps<{
    dialog: Dialog
}>()

const open = defineModel<boolean>('open', {default: false})

const user = useUserStore()
const value = ref<SelectKey[]>([])
const loading = ref(false)

watch(open, show => {
    if (show) {
        value.value = []
    }
})

async function submit() {
    const userid = value.value.find((key): key is number => !isGroupKey(key))
    if (!userid) {
        toast.warning($L('请选择新的群主'))
        return
    }
    loading.value = true
    try {
        toast.success(await transferOwner(dialog, userid))
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('转让群主身份')">
        <DooForm>
            <DooFormItem :label="$L('新的群主')">
                <UserSelect v-model="value" :multiple-max="1" :disabled-choice="[user.userId]" :title="$L('选择新的群主')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('确定转让') }}</DooButton>
        </template>
    </DooModal>
</template>
