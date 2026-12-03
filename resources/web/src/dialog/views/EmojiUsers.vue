<script setup lang="ts">
/**
 * 表情回应详情（右侧抽屉）：回应人列表，点人打开和他的单聊
 */
import {ref} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {openDialogUser} from '../open'

const {symbol, userids} = defineProps<{
    symbol: string
    userids: number[]
}>()

const open = defineModel<boolean>('open', {default: false})

const opening = ref(false)

async function chat(userid: number) {
    if (opening.value) {
        return
    }
    opening.value = true
    try {
        await openDialogUser(userid)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        opening.value = false
    }
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="400">
        <template #title>
            <span class="mr-2 text-[22px]">{{ symbol }}</span>{{ $L('回应详情') }} ({{ userids.length }})
        </template>
        <ul class="p-1.5">
            <li v-for="userid in userids" :key="userid">
                <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-md p-3 text-left text-[14px] text-text pointer-fine:hover:bg-fill-hover" @click="chat(userid)">
                    <UserAvatar :userid="userid" :size="32" />
                    <UserName :userid="userid" class="min-w-0 truncate" />
                </button>
            </li>
        </ul>
    </DooDrawer>
</template>
