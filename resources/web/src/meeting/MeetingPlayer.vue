<script setup lang="ts">
/**
 * 会议里一个人的画面：有视频放视频，没有时用头像铺底；右下角头像（悬停显示名字），右上角关麦 / 关摄像头图标
 * - 轨道有了就播放（自己的音频不播）；每 3 秒检查一次，停了就重新播放
 * - 成员资料走用户缓存（未登录的访客看不到成员资料，同旧版）；访客（uid ≥ 40 亿）调 users/meeting/tourist
 */
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {MicOff, VideoOff} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import DooAvatar from '@/ui/DooAvatar.vue'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import type {Participant} from './call'
import {meetingUserid} from './uid'

const {player, local = false} = defineProps<{
    player: Participant
    local?: boolean
}>()

const userStore = useUserStore()
const basic = useUserBasicStore()
const screen = useTemplateRef<HTMLElement>('screen')
const tourist = ref<{nickname?: string, userimg?: string}>({})

const userid = computed(() => meetingUserid(player.uid))
const info = computed(() => {
    if (userid.value) {
        return userStore.userId > 0 ? basic.request(userid.value) : undefined
    }
    return tourist.value
})
const name = computed(() => info.value?.nickname ?? '')
const avatar = computed(() => info.value?.userimg ?? '')

watch(userid, async id => {
    if (id || !player.uid) {
        return
    }
    try {
        tourist.value = (await get<{nickname?: string, userimg?: string}>('users/meeting/tourist', {tourist_id: player.uid})).data
    } catch (error) {
        alertApiError(error)
    }
}, {immediate: true})

function play(type: 'audio' | 'video') {
    void nextTick(() => {
        try {
            if (type === 'audio') {
                if (!local) {
                    player.audioTrack?.play()
                }
            } else if (screen.value) {
                player.videoTrack?.play(screen.value)
            }
        } catch (error) {
            console.warn('[meeting] play', error)
        }
    })
}

watch(() => player.audioTrack, track => track && play('audio'), {immediate: true})
watch(() => player.videoTrack, track => track && play('video'), {immediate: true})

const timer = setInterval(() => {
    if (player.audioTrack && !local && !player.audioTrack.isPlaying) {
        play('audio')
    }
    if (player.videoTrack && !player.videoTrack.isPlaying) {
        play('video')
    }
}, 3000)
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div class="relative">
        <div ref="screen" class="relative z-1 aspect-square w-full overflow-hidden rounded-xl">
            <div
                class="absolute inset-0 -z-1 bg-fill-pressed bg-size-[136%] bg-center bg-no-repeat"
                :style="avatar ? {backgroundImage: `url(&quot;${avatar}&quot;)`} : undefined"
            />
        </div>
        <div v-tooltip="name" class="absolute -right-2 -bottom-2 z-2 rounded-full border-2 border-surface">
            <DooAvatar :src="avatar" :size="36">{{ name.slice(0, 1) }}</DooAvatar>
        </div>
        <div class="absolute top-1 right-2 z-2 flex items-center gap-2 text-danger">
            <MicOff v-if="!player.audioTrack" class="size-4.5" />
            <VideoOff v-if="!player.videoTrack" class="size-4.5" />
        </div>
    </div>
</template>
