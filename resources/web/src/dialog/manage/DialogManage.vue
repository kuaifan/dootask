<script setup lang="ts">
/**
 * 会话导航栏管理菜单对应的抽屉和弹窗：群组设置、修改资料、修改提示词、转让群主、举报投诉
 * - 外面调 run(action) 打开；群组设置里点群名旁的笔也打开修改资料
 */
import {ref} from 'vue'
import type {DialogManageAction} from '../views/DialogHeader.vue'
import type {Dialog} from '../types'
import AiPromptModal from './AiPromptModal.vue'
import ComplaintDrawer from './ComplaintDrawer.vue'
import GroupInfoDrawer from './GroupInfoDrawer.vue'
import ModifyModal from './ModifyModal.vue'
import TransferModal from './TransferModal.vue'

const {dialog} = defineProps<{
    dialog: Dialog
}>()

const opens = ref<Record<DialogManageAction, boolean>>({
    groupInfo: false,
    edit: false,
    aiPrompt: false,
    transfer: false,
    report: false,
})

function run(action: DialogManageAction) {
    opens.value[action] = true
}

defineExpose({run})
</script>

<template>
    <GroupInfoDrawer v-if="dialog.type === 'group'" v-model:open="opens.groupInfo" :dialog="dialog" @edit="run('edit')" />
    <ModifyModal v-model:open="opens.edit" :dialog="dialog" />
    <AiPromptModal v-model:open="opens.aiPrompt" :dialog-id="dialog.id" />
    <TransferModal v-if="dialog.type === 'group'" v-model:open="opens.transfer" :dialog="dialog" />
    <ComplaintDrawer v-model:open="opens.report" :dialog-id="dialog.id" />
</template>
