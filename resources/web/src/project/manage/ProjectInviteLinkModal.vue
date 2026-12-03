<script setup lang="ts">
/**
 * 邀请链接：打开时拉链接并自动复制（全选）；可刷新链接（原链接失效，先确认）
 */
import {$L} from '@/i18n'
import {nextTick, ref, useTemplateRef, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {copyText} from '@/app/copy'
import {loadInvite} from './manage'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const input = useTemplateRef<{focus: (options?: {cursor?: 'all'}) => void}>('input')
const url = ref('')
const loading = ref(false)

watch(open, show => {
    if (show) {
        url.value = ''
        void load(false)
    }
})

async function load(refresh: boolean) {
    loading.value = true
    try {
        url.value = await loadInvite(projectId, refresh)
        void copy()
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function selectAll() {
    void nextTick(() => input.value?.focus({cursor: 'all'}))
}

async function copy() {
    if (url.value) {
        selectAll()
        await copyText(url.value)
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('邀请链接')">
        <DooForm>
            <DooFormItem :label="$L('链接地址')">
                <DooInput ref="input" v-model="url" type="textarea" :rows="3" readonly @focus="selectAll" />
                <div class="py-[5px] leading-5.5 break-all text-text-3">
                    {{ $L('可通过此链接直接加入项目。') }}
                    <DooPopover confirm :title="$L('注意：刷新将导致原来的邀请链接失效！')" @confirm="load(true)">
                        <a class="cursor-pointer text-primary">{{ $L('刷新链接') }}</a>
                    </DooPopover>
                </div>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="copy">{{ $L('复制') }}</DooButton>
        </template>
    </DooModal>
</template>
