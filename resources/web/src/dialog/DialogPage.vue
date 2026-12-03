<script setup lang="ts">
/**
 * 移动端会话页（/manage/dialog/:dialogId，要定位的消息放在 msg 参数，打开后定位过去）
 * - 直接打开地址而本地没有这个会话时先拉一次，拉不到提示后返回
 * - 会话被删除 / 隐藏后返回
 */
import {computed, watch} from 'vue'
import {useRoute} from 'vue-router'
import {alertApiError} from '@/api/feedback'
import {goBack} from '@/app/navigation'
import DialogWindow from './DialogWindow.vue'
import {useDialogStore} from './store'

// 层内的 useRoute() 是本层自己的路由
const route = useRoute()
const dialogs = useDialogStore()

const dialogId = computed(() => Number(route.params['dialogId']) || 0)
const locateMsg = computed(() => ({id: Number(route.query['msg']) || 0, seq: 0}))

watch(dialogId, id => {
    if (id > 0 && !dialogs.find(id)) {
        dialogs.loadOne(id, 300).catch(error => {
            alertApiError(error)
            goBack()
        })
    }
}, {immediate: true})

watch(() => !!dialogs.find(dialogId.value), (exists, existed) => {
    if (existed && !exists) {
        goBack()
    }
})
</script>

<template>
    <div class="flex h-full flex-col bg-bg pt-(--safe-top) pb-(--safe-bottom)">
        <DialogWindow :dialog-id="dialogId" :locate-msg="locateMsg" back class="flex-1" @back="goBack" />
    </div>
</template>
