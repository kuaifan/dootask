<script setup lang="ts">
/**
 * 转发：先选转发对象（最多 50 个，可选群组和机器人），确定后弹出确认转发；确认成功后两层一起关
 *
 * <Forwarder v-model:open="show" :messages="[message]" @done="cancelSelect" />
 */
import {ref, watch} from 'vue'
import {$L} from '@/i18n'
import type {SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import type {DialogMessage} from '../types'
import ForwardConfirm from './ForwardConfirm.vue'

const {messages} = defineProps<{
    /** 要转发的消息：一条为单条转发，多条可选逐条或合并 */
    messages: DialogMessage[]
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    done: []
}>()

const MAX_TARGETS = 50

const targets = ref<SelectKey[]>([])
const confirmOpen = ref(false)

watch(open, show => {
    if (show) {
        targets.value = []
    }
})

// 选好对象不关选择器，先确认；确认取消后还能回来改
function confirm(keys: SelectKey[]): false {
    targets.value = keys
    confirmOpen.value = true
    return false
}

function done() {
    open.value = false
    emit('done')
}
</script>

<template>
    <UserSelectModal
        v-model:open="open"
        :title="$L('转发')"
        :multiple-max="MAX_TARGETS"
        :show-select-all="false"
        show-dialog
        show-bot
        :before-submit="confirm"
    />
    <ForwardConfirm v-model:open="confirmOpen" :targets="targets" :messages="messages" @done="done" />
</template>
