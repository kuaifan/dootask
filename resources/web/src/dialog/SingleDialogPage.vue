<script setup lang="ts">
/**
 * 会话独立页 /single/dialog/:dialogId（Electron 子窗口、浏览器新标签），要定位的消息放在 msg 参数
 * - 本页会话记为当前会话：再打开它（如点了它的消息链接）时原地定位，打开别的会话另开窗口（见 open.ts）
 * - 标题为会话名；id 不是数字时不渲染；本地没有这个会话时先拉，拉不到报错后关闭窗口；会话被删除 / 隐藏后关闭窗口
 * - 竖屏时导航栏有返回键，点了关闭窗口；Electron 子窗口不显示（系统自带关闭按钮）
 * - 隐藏系统标题栏：导航栏让出系统按钮，空白处拖动窗口（见 DialogHeader）
 */
import {computed, onScopeDispose, watch} from 'vue'
import {useRoute} from 'vue-router'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {env} from '@/platform/env'
import DialogWindow from './DialogWindow.vue'
import {currentDialog} from './open'
import {useDialogStore} from './store'

const route = useRoute()
const dialogs = useDialogStore()

const dialogId = computed(() => routeId(route.params['dialogId']))
const dialog = computed(() => dialogs.find(dialogId.value))
const locateMsg = computed(() => ({id: currentDialog.msgId, seq: currentDialog.seq}))

watch(dialogId, id => {
    Object.assign(currentDialog, {id, msgId: routeId(route.query['msg']), seq: currentDialog.seq + 1})
}, {immediate: true})
onScopeDispose(() => Object.assign(currentDialog, {id: 0, msgId: 0}))

const {spinning} = useSingleLoad(dialogId, async () => {
    if (!dialogId.value || dialog.value) {
        return null
    }
    return dialogs.loadOne(dialogId.value)
}, {closeOnError: true})

watch(() => [dialogId.value, !!dialog.value] as const, ([id, exists], [prevId, existed]) => {
    if (id === prevId && existed && !exists) {
        closeWindow()
    }
})

usePageTitle(() => dialog.value?.name ?? '')

function closeWindow() {
    window.close()
}
</script>

<template>
    <main class="relative flex h-dvh flex-col bg-bg pt-(--safe-top) pb-(--safe-bottom)">
        <DialogWindow v-if="dialog" :dialog-id :locate-msg single :back="windowState.portrait && !env.isSubWindow" class="flex-1" @back="closeWindow" />
        <div v-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
