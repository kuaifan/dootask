<script setup lang="ts">
/**
 * /meeting/:meetingId/:sharekey?：分享链接访客、Electron 会议子窗口（type=direct 直接进会）
 * - query：nickname、avatar、audio、video、type（direct / join，默认 join）；频道 ID 不能改
 * - 页面本身是空白底，表单和会议画面由全局的 MeetingManager 显示
 */
import {onMounted} from 'vue'
import {useRoute} from 'vue-router'
import {openGuest} from './manager'

const route = useRoute()

function text(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

onMounted(() => {
    const {meetingId, sharekey} = route.params
    const {nickname, avatar, audio, video, type} = route.query
    openGuest({
        meetingid: text(meetingId),
        sharekey: text(sharekey),
        nickname: text(nickname),
        avatar: text(avatar),
        audio: Number(audio) > 0,
        video: Number(video) > 0,
        direct: type === 'direct',
    })
})
</script>

<template>
    <main class="h-dvh bg-bg" />
</template>
