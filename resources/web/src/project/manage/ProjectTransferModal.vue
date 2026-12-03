<script setup lang="ts">
/**
 * 移交项目：单选新负责人后提交，成功后重拉项目和任务
 */
import {$L} from '@/i18n'
import {ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {toast} from '@/ui/toast'
import UserSelect from '@/user/select/UserSelect.vue'
import type {SelectKey} from '@/user/select/items'
import {transferProject} from './manage'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const owner = ref<SelectKey[]>([])
const loading = ref(false)

watch(open, show => {
    if (show) {
        owner.value = []
    }
})

async function submit() {
    loading.value = true
    try {
        toast.success(await transferProject(projectId, Number(owner.value[0] ?? 0)))
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('移交项目')">
        <DooForm>
            <DooFormItem :label="$L('新项目负责人')">
                <UserSelect v-model="owner" :multiple-max="1" :title="$L('选择项目负责人')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('移交') }}</DooButton>
        </template>
    </DooModal>
</template>
