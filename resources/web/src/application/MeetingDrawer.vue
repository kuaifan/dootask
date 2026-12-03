<script setup lang="ts">
/**
 * 在线会议抽屉（应用中心「在线会议」打开，宽 720）
 * - 新建会议 / 加入会议两张卡片（一行一张，图标在左），说明文字过长时截断，点开看全文；开会议时抽屉不关
 * - 管理员在标题栏右边多一个「会议设置」，叠一层抽屉（宽 600）打开
 */
import {computed, ref} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {LogIn, Plus, Settings} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import MeetingSetting from '@/setting/admin/MeetingSetting.vue'
import {runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'

const user = useUserStore()
const settingOpen = ref(false)
const fullscreen = useMediaQuery('(width < 768px)')

const items = computed(() => [
    {
        key: 'create',
        icon: 'meeting-create',
        buttonIcon: Plus,
        button: $L('新建会议'),
        desc: $L('创建一个全新的会议视频会议，与会者可以在实时中进行面对面的视听交流。') + $L('通过视频会议平台，参与者可以分享屏幕、共享文档，并与其他与会人员进行讨论和协。'),
    },
    {
        key: 'join',
        icon: 'meeting-join',
        buttonIcon: LogIn,
        button: $L('加入会议'),
        desc: $L('加入视频会议，参与已经创建的会议，在会议过程中与其他参会人员进行远程实时视听交流和协作。'),
    },
])

function start(key: string) {
    if (key === 'create') {
        runCommand('meeting.create', {userids: [user.userId]})
    } else {
        runCommand('meeting.join')
    }
}
</script>

<template>
    <div class="px-5 pb-5">
        <div class="flex items-center justify-between gap-4" :class="fullscreen ? 'h-14 pr-9' : 'h-16 pr-11'">
            <div class="text-[20px] leading-none font-medium text-text">{{ $L('会议') }}</div>
            <DooButton v-if="user.isAdmin" type="primary" plain :icon="Settings" @click="settingOpen = true"><template v-if="!fullscreen">{{ $L('会议设置') }}</template></DooButton>
        </div>
        <div class="grid gap-4">
            <div v-for="item in items" :key="item.key" class="flex gap-4 rounded-lg bg-fill-hover p-5">
                <img class="size-12 shrink-0" :src="apiUrl(`../images/application/${item.icon}.svg`)" alt="">
                <div class="min-w-0 flex-1">
                    <p class="line-clamp-3 cursor-pointer text-[13px] leading-5 text-text-2" @click="dialog.info({content: item.desc})">{{ item.desc }}</p>
                    <DooButton class="mt-4" type="primary" :icon="item.buttonIcon" @click="start(item.key)">{{ item.button }}</DooButton>
                </div>
            </div>
        </div>
        <DooDrawer v-model:open="settingOpen" :size="600">
            <template #title>{{ $L('会议设置') }}</template>
            <MeetingSetting />
        </DooDrawer>
    </div>
</template>
