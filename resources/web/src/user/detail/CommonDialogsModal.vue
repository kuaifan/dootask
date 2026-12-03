<script setup lang="ts">
/**
 * 共同群组（看自己时是「我的群组」）：分页列表，点一项打开该会话并通知资料卡一起关掉
 */
import {watch} from 'vue'
import {ChevronRight, Users} from 'lucide-vue-next'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {formatDialogTime} from '@/dialog/list'
import {openDialog} from '@/dialog/open'
import type {Dialog} from '@/dialog/types'
import {$L} from '@/i18n'
import {fetchCommonDialogs} from './api'
import {usePagedList} from './paged'

const {userid, total, mine = false} = defineProps<{
    userid: number
    total: number
    /** 看的是自己 */
    mine?: boolean
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    opened: []
}>()

const dialogs = usePagedList(page => fetchCommonDialogs(userid, page))

watch(open, value => {
    if (value) {
        void dialogs.load()
    }
})

function enter(dialog: Dialog) {
    void openDialog(dialog.id)
    open.value = false
    emit('opened')
}
</script>

<template>
    <DooModal v-model:open="open" :title="mine ? $L('我的群组 ((*)个)', total) : $L('共同群组 ((*)个)', total)" :width="500">
        <div v-if="dialogs.loading && dialogs.list.length === 0" class="flex justify-center py-10"><DooSpin /></div>
        <div v-else-if="dialogs.list.length === 0" class="flex flex-col items-center gap-3 py-10 text-text-3">
            <DooIcon class="text-[48px] text-text-4" :icon="Users" />
            <p>{{ $L('暂无共同群组') }}</p>
        </div>
        <template v-else>
            <ul class="-mx-2">
                <li
                    v-for="dialog in dialogs.list"
                    :key="dialog.id"
                    class="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-fill-hover"
                    @click="enter(dialog)"
                >
                    <DialogAvatar :avatar="dialog.avatar" :group-type="dialog.group_type" :size="42" />
                    <div class="min-w-0 flex-1">
                        <div class="truncate text-text">{{ dialog.name }}</div>
                        <div class="mt-0.5 text-[12px] text-text-3">{{ $L('(*) 人', dialog.people ?? 0) }}</div>
                    </div>
                    <span v-if="dialog.last_at" class="shrink-0 text-[12px] text-text-3">{{ formatDialogTime(dialog.last_at) }}</span>
                    <DooIcon class="shrink-0 text-text-4" :icon="ChevronRight" />
                </li>
            </ul>
            <div v-if="dialogs.hasMore" class="mt-3 flex justify-center">
                <DooButton :loading="dialogs.loading" @click="dialogs.more()">{{ $L('加载更多') }}</DooButton>
            </div>
        </template>
    </DooModal>
</template>
