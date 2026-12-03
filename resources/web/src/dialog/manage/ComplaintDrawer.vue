<script setup lang="ts">
/**
 * 匿名举报（500 宽抽屉）：举报类型（必选，点已选的取消）+ 原因（必填）+ 截图（最多 5 张）
 * - complaint/submit 成功后提示"举报成功"并关闭
 */
import {computed, ref, watch} from 'vue'
import {Plus} from 'lucide-vue-next'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {complaintTypes} from '@/complaint/complaint'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import ImageUpload from '@/upload/ImageUpload.vue'
import type {ImageValue} from '@/upload/image'

const {dialogId} = defineProps<{
    dialogId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const type = ref(0)
const reason = ref('')
const images = ref<ImageValue[]>([])
const loading = ref(false)

const types = computed(complaintTypes)

watch(open, show => {
    if (show) {
        type.value = 0
        reason.value = ''
        images.value = []
    }
})

function toggle(id: number) {
    type.value = type.value === id ? 0 : id
}

async function submit() {
    if (!type.value) {
        void dialog.error($L('请选择举报类型'))
        return
    }
    if (!reason.value.trim()) {
        void dialog.error($L('请填写举报原因'))
        return
    }
    loading.value = true
    try {
        await post('complaint/submit', {dialog_id: dialogId, type: type.value, reason: reason.value, imgs: images.value})
        void dialog.success($L('举报成功'))
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="500">
        <template #title>{{ $L('匿名举报') }}</template>
        <div class="flex min-h-full flex-col px-6 text-[14px] text-text">
            <div class="mt-[18px] border-b border-separator pb-2.5 after:text-danger after:content-['*']">{{ $L('请选择举报类型') }}:</div>
            <DooRadioGroup v-model="type" vertical class="w-full">
                <label
                    v-for="item in types"
                    :key="item.id"
                    class="flex w-full cursor-pointer items-center justify-between border-b border-separator py-3 active:bg-fill-hover"
                    @click.prevent="toggle(item.id)"
                >
                    <span :class="{'text-primary': type === item.id}">{{ item.label }}</span>
                    <DooRadio :value="item.id" />
                </label>
            </DooRadioGroup>
            <div class="mt-[18px] after:text-danger after:content-['*']">{{ $L('请输入举报原因') }}:</div>
            <DooInput
                v-model="reason"
                type="textarea"
                class="mt-3"
                :maxlength="500"
                :autosize="{minRows: 4, maxRows: 8}"
                :placeholder="$L('请输入填写详细的举报原因，以使我们更好的帮助你解决问题')"
            />
            <div class="mt-[18px]">
                <ImageUpload v-model="images" :max="5" :width="2048" :height="2048" whcut="percentage" />
            </div>
            <div class="my-[18px] flex justify-center">
                <DooButton type="primary" :icon="Plus" :loading="loading" @click="submit">{{ $L('提交') }}</DooButton>
            </div>
        </div>
    </DooDrawer>
</template>
