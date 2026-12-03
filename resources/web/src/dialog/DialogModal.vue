<script setup lang="ts">
/**
 * 会话弹窗（横屏、不在消息页时打开会话）：宽 90%、最宽 720、高 600；已打开时再打开会话则置顶
 */
import {onScopeDispose, useTemplateRef} from 'vue'
import DooModal from '@/ui/DooModal.vue'
import DialogWindow from './DialogWindow.vue'
import {closeDialog, currentDialog, dialogModalOpen, onDialogModalRaise} from './open'

const modal = useTemplateRef<InstanceType<typeof DooModal>>('modal')

function onOpen(open: boolean) {
    if (!open) {
        closeDialog()
    }
}

onScopeDispose(onDialogModalRaise(() => modal.value?.moveTop()))
</script>

<template>
    <DooModal ref="modal" :open="dialogModalOpen" :width="90" bare class="h-[600px] max-w-[720px]!" @update:open="onOpen">
        <DialogWindow v-if="currentDialog.id > 0" :dialog-id="currentDialog.id" :locate-msg="{id: currentDialog.msgId, seq: currentDialog.seq}" closable class="flex-1" @close="closeDialog" />
    </DooModal>
</template>
