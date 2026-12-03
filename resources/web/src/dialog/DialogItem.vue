<script setup lang="ts">
/**
 * 会话列表的一行
 * - 标题行：[待办N]、[@N]、机器人图标、状态标签、名称、单聊里自己发的最后一条的已读对勾、时间
 * - 第二行：有草稿（且不是当前会话）显示草稿；否则群聊显示发送者，再加表情回应和消息摘要；没有消息时显示对方职位
 * - 未读角标贴在头像右上（免打扰为灰色）；会话背景色；任务已完成的会话右下角有完成水印
 */
import {computed} from 'vue'
import {BellOff, Bot, Check, CheckCheck, CircleCheckBig, Sparkles} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {taskBgColor} from '@/task/colors'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import DialogAvatar from './DialogAvatar.vue'
import {useDraftStore} from './drafts'
import {draftPreview, formatDialogTime, lastSenderId, todoText} from './list'
import {messageDesc} from './message-desc'
import {dialogCompleted, dialogTags, dialogUnread, isAiBotDialog} from './rules'
import type {Dialog} from './types'

const {dialog, current = false, active = false, operate = false, top = false, line = false} = defineProps<{
    dialog: Dialog
    /** 是当前打开的会话（不显示草稿） */
    current?: boolean
    /** 高亮 */
    active?: boolean
    /** 正在对它弹出菜单（描边） */
    operate?: boolean
    /** 置顶底色 */
    top?: boolean
    /** 底部分隔线（竖屏） */
    line?: boolean
}>()

const userStore = useUserStore()
const basic = useUserBasicStore()
const drafts = useDraftStore()

const tags = computed(() => dialogTags(dialog).filter(({type}) => type !== 'success'))
const completed = computed(() => dialogCompleted(dialog))
const unread = computed(() => dialogUnread(dialog, true))
const mention = computed(() => dialog.mention ?? 0)

/** 单聊里自己发的最后一条：全部已读两个勾，否则一个勾（和自己的会话不显示） */
const readIcon = computed(() => {
    const msg = dialog.last_msg
    if (dialog.type !== 'user' || !msg || msg.userid !== userStore.userId || dialog.dialog_user?.userid === userStore.userId) {
        return null
    }
    return msg.percentage === 100 ? CheckCheck : Check
})

const draft = computed(() => {
    if (current || !drafts.hasDraftTag(dialog.id)) {
        return null
    }
    return draftPreview(drafts.draft(dialog.id)?.content ?? '')
})

const sender = computed(() => {
    const msg = dialog.last_msg
    if (dialog.type !== 'group' || !msg) {
        return ''
    }
    const userid = lastSenderId(msg)
    if (!userid) {
        return ''
    }
    return userid === userStore.userId ? $L('[self_sender].你') : basic.request(userid)?.nickname ?? ''
})

const emoji = computed(() => dialog.last_msg?.emoji?.[0]?.symbol ?? '')

const summary = computed(() => {
    const desc = messageDesc(dialog.last_msg)
    const profession = dialog.dialog_user?.profession
    return desc || (profession ? `[${profession}]` : '')
})

const PREFIX = 'relative mr-1 shrink-0 pr-1 after:absolute after:top-1/2 after:right-0 after:-translate-y-1/2 after:text-text-3 after:content-[":"]'
</script>

<template>
    <li
        class="relative flex cursor-pointer list-none items-start px-3 py-4"
        :class="{
            'bg-fill': top,
            'bg-fill-pressed!': active || operate,
        }"
        :style="{backgroundColor: taskBgColor(dialog.color) || undefined}"
    >
        <div class="m-0.5 size-[42px] shrink-0">
            <DialogAvatar v-if="dialog.type === 'group'" :avatar="dialog.avatar" :group-type="dialog.group_type" :size="42" />
            <UserAvatar v-else-if="dialog.dialog_user" :userid="dialog.dialog_user.userid" :size="42" />
            <DialogAvatar v-else person :size="42" />
        </div>
        <div class="flex w-0 flex-1 flex-col pl-3">
            <div class="flex items-center leading-6">
                <span v-if="dialog.todo_num" class="mr-1 shrink-0 font-semibold text-danger">[{{ $L('待办') }}{{ todoText(dialog.todo_num) }}]</span>
                <span v-if="mention > 0" class="mr-1 shrink-0 font-semibold text-danger">[@{{ mention }}]</span>
                <DooIcon v-if="dialog.bot" :icon="isAiBotDialog(dialog) ? Sparkles : Bot" class="mr-1 shrink-0 text-[16px] text-primary" />
                <DooTag v-for="tag in tags" :key="tag.text" :type="tag.type" class="mr-1">{{ $L(tag.text) }}</DooTag>
                <span class="min-w-0 flex-1 truncate text-text" :class="windowState.portrait ? 'text-[15px]' : 'text-[14px]'">{{ dialog.name }}</span>
                <DooIcon v-if="readIcon" :icon="readIcon" class="ml-2 shrink-0 scale-90 text-[12px] text-primary" />
                <em v-if="dialog.last_at" class="ml-2 shrink-0 text-[12px] text-text-3 not-italic">{{ formatDialogTime(dialog.last_at) }}</em>
            </div>
            <div class="flex min-h-6 items-center leading-6 text-text-3" :class="[windowState.portrait ? 'text-[13px]' : 'text-[12px]', {'pr-9': completed}]">
                <template v-if="draft !== null">
                    <span :class="PREFIX" class="text-danger">[{{ $L('草稿') }}]</span>
                    <span class="min-w-0 flex-1 truncate">{{ draft }}</span>
                </template>
                <template v-else>
                    <span v-if="sender" :class="PREFIX" class="max-w-[50%] shrink truncate">{{ sender }}</span>
                    <em v-if="emoji" class="mr-1 h-5 w-[26px] shrink-0 rounded-full bg-text-3/25 text-center text-[14px] leading-5 not-italic">{{ emoji }}</em>
                    <span class="min-w-0 flex-1 truncate">{{ summary }}</span>
                </template>
                <DooIcon v-if="dialog.silence" :icon="BellOff" class="shrink-0 pl-1 text-[15px] text-text-3/50" />
            </div>
        </div>
        <DooBadge class="absolute top-3 left-15 -translate-x-full" size="small" :type="dialog.silence ? 'neutral' : 'danger'" :count="unread" />
        <DooIcon v-if="completed" :icon="CircleCheckBig" class="pointer-events-none absolute right-3 bottom-[5px] z-2 text-[28px] text-success-text opacity-20" />
        <div v-if="line" class="absolute right-0 bottom-0 left-[68px] h-px origin-bottom scale-y-50 bg-separator" />
    </li>
</template>
