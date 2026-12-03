<script setup lang="ts">
/**
 * 会议（全局挂在 App 根上，/meeting 访客页也要用）：新会议 / 加入会议表单、会议画面、最小化悬浮球、邀请
 * - 登记 meeting.create / meeting.join / meeting.open / meeting.joinLink 命令；App 里接 __onMeetingEvent
 * - 会议画面关不掉，Esc / 返回 / 离开都走"确定要离开会议吗？"；最小化时画面卸载，轨道留在 call.ts，恢复后重新播放
 */
import {computed, onScopeDispose, ref, useTemplateRef} from 'vue'
import {LogOut, Mic, MicOff, Minimize2, UserPlus, Video, VideoOff} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L, languageName} from '@/i18n'
import {isApp} from '@/platform/env'
import {registerCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import {agoraErrorCode} from './agora'
import {agoraErrorMessage} from './agora-errors'
import {callState, toggleTrack} from './call'
import {
    confirmLeave,
    copyLink,
    meetingState,
    openCreate,
    openInvite,
    openJoin,
    sendInvitation,
    setupAppMeeting,
    submitForm,
} from './manager'
import MeetingBall from './MeetingBall.vue'
import MeetingPlayer from './MeetingPlayer.vue'

const user = useUserStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const inviteKeys = ref<SelectKey[]>([])
const inviting = ref(false)
const copying = ref(false)

const isJoin = computed(() => meetingState.form.type === 'join')
const rules = computed<FormRules>(() => ({
    username: {required: true, message: $L('请输入你的姓名！'), trigger: 'change'},
}))

async function submit() {
    if (await form.value?.validate()) {
        await submitForm()
    }
}

const meetingOpen = computed({
    get: () => callState.active && !meetingState.mini,
    set: () => {},
})

function beforeMeetingClose() {
    void confirmLeave()
    return false
}

async function toggle(type: 'audio' | 'video') {
    try {
        await toggleTrack(type)
    } catch (error) {
        void dialog.error({
            content: agoraErrorMessage(agoraErrorCode(error), languageName) || $L(type === 'audio' ? '开启麦克风失败！' : '开启摄像头失败！'),
        })
    }
}

function invite() {
    inviteKeys.value = []
    openInvite()
}

async function submitInvite() {
    inviting.value = true
    try {
        await sendInvitation(inviteKeys.value)
    } finally {
        inviting.value = false
    }
}

async function copyInviteLink() {
    copying.value = true
    try {
        await copyLink()
    } finally {
        copying.value = false
    }
}

const disposers = [
    registerCommand('meeting.create', options => openCreate(options ?? {})),
    registerCommand('meeting.join', () => openJoin()),
    registerCommand('meeting.open', ({meetingid, name}) => openJoin({meetingid, name})),
    registerCommand('meeting.joinLink', meetingid => openJoin({meetingid})),
    ...isApp ? [setupAppMeeting()] : [],
]
onScopeDispose(() => disposers.forEach(dispose => dispose()))
</script>

<template>
    <!-- 新会议 / 加入会议 -->
    <DooModal
        v-model:open="meetingState.formOpen"
        :title="$L(isJoin ? '加入会议' : '新会议')"
        :closable="!meetingState.form.sharekey"
    >
        <DooForm ref="form" :model="meetingState.form" :rules="rules" @submit="submit">
            <template v-if="isJoin">
                <DooFormItem v-if="meetingState.form.name" :label="$L('会议主题')">
                    <DooInput v-model="meetingState.form.name" disabled />
                </DooFormItem>
                <DooFormItem v-if="meetingState.form.sharekey" prop="username" :label="$L('你的姓名')">
                    <DooInput v-model="meetingState.form.username" :placeholder="$L('请输入你的姓名')" />
                </DooFormItem>
                <DooFormItem prop="meetingid" :label="$L('会议频道ID')">
                    <DooInput v-model="meetingState.form.meetingid" :disabled="meetingState.form.meetingdisabled" :placeholder="$L('请输入会议频道ID')" />
                </DooFormItem>
            </template>
            <template v-else>
                <DooFormItem prop="name" :label="$L('会议主题')">
                    <DooInput v-model="meetingState.form.name" :maxlength="50" :placeholder="$L('选填')" />
                </DooFormItem>
                <DooFormItem prop="userids" :label="$L('邀请成员')">
                    <UserSelect v-model="meetingState.form.userids" :uncancelable="[user.userId]" :multiple-max="20" :title="$L('选择邀请成员')" />
                </DooFormItem>
            </template>
            <DooFormItem prop="tracks">
                <DooCheckboxGroup v-model="meetingState.form.tracks">
                    <DooCheckbox value="audio">{{ $L('麦克风') }}</DooCheckbox>
                    <DooCheckbox value="video">{{ $L('摄像头') }}</DooCheckbox>
                </DooCheckboxGroup>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton v-if="!meetingState.form.sharekey" @click="meetingState.formOpen = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="meetingState.loading > 0" @click="submit">{{ $L(isJoin ? '加入会议' : '开始会议') }}</DooButton>
        </template>
    </DooModal>

    <!-- 会议画面 -->
    <DooModal
        v-model:open="meetingOpen"
        :title="meetingState.form.name"
        :mask="false"
        :before-close="beforeMeetingClose"
        fullscreen
    >
        <ul :class="windowState.portrait ? 'flex flex-wrap gap-3' : 'grid grid-cols-[repeat(auto-fill,210px)] justify-between gap-6'">
            <li v-if="callState.local" :class="windowState.portrait && 'w-[calc(50%-6px)] max-w-[180px]'">
                <MeetingPlayer :player="callState.local" local />
            </li>
            <li v-for="item in callState.remotes" :key="item.uid" :class="windowState.portrait && 'w-[calc(50%-6px)] max-w-[180px]'">
                <MeetingPlayer :player="item" />
            </li>
        </ul>
        <template #footer>
            <div class="flex w-full justify-end gap-2.5">
                <DooButton type="primary" :loading="callState.audioLoading" :icon="callState.local?.audioTrack ? Mic : MicOff" @click="toggle('audio')" />
                <DooButton type="primary" :loading="callState.videoLoading" :icon="callState.local?.videoTrack ? Video : VideoOff" @click="toggle('video')" />
                <template v-if="windowState.portrait">
                    <DooButton type="primary" :loading="copying" :icon="UserPlus" @click="invite" />
                    <DooButton v-if="!meetingState.form.sharekey" type="primary" :icon="Minimize2" @click="meetingState.mini = true" />
                    <DooButton type="warning" :icon="LogOut" @click="confirmLeave" />
                </template>
                <template v-else>
                    <DooButton type="primary" @click="invite">{{ $L('邀请') }}</DooButton>
                    <DooButton v-if="!meetingState.form.sharekey" type="primary" @click="meetingState.mini = true">{{ $L('最小化') }}</DooButton>
                    <DooButton type="warning" @click="confirmLeave">{{ $L('离开会议') }}</DooButton>
                </template>
            </div>
        </template>
    </DooModal>

    <MeetingBall
        v-if="callState.active && meetingState.mini"
        :audio="!!callState.local?.audioTrack"
        :video="!!callState.local?.videoTrack"
        @click="meetingState.mini = false"
    />

    <!-- 邀请 -->
    <DooModal v-model:open="meetingState.inviteOpen" :title="$L('邀请加入')">
        <DooForm>
            <DooFormItem :label="$L('邀请成员')">
                <UserSelect v-model="inviteKeys" :multiple-max="20" :title="$L('选择邀请成员')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton :loading="copying" @click="copyInviteLink">{{ $L('复制链接') }}</DooButton>
            <DooButton type="primary" :loading="inviting" @click="submitInvite">{{ $L('发送邀请') }}</DooButton>
        </template>
    </DooModal>
</template>
