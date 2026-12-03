<script setup lang="ts">
/**
 * 模板消息（服务端生成）：机器人命令回复、审批通知、任务列表、文件下载、通用文字
 * - 机器人回复见 bot/templates.ts；/hello 是一句话；不认识的 / 开头命令提示"不支持的指令"
 * - 点击图片、@任务、命令（.mark-set 填进输入框）见 content-click.ts
 */
import {computed} from 'vue'
import {openExternal} from '@/app/open'
import {$L} from '@/i18n'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import {botTemplate, type BotTemplateMessage} from '../bot/templates'
import {useContentClick} from '../content-click'
import {onImageError} from '../image-failed'
import {templateLines, templateMentions, templateTitle} from '../preset-text'
import type {DialogMessage} from '../types'
import ApproveCard, {type ApproveData} from './ApproveCard.vue'
import './content.css'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const APPROVE_KINDS = {
    approve_reviewer: 'reviewer',
    approve_submitter: 'submitter',
    approve_notifier: 'notifier',
    approve_comment_notifier: 'comment',
} as const

const user = useUserStore()
const msg = computed(() => message.msg ?? {})
const type = computed(() => String(msg.value.type ?? ''))
const str = (value: unknown) => typeof value === 'string' ? value : ''
const markdown = computed(() => botTemplate(msg.value as BotTemplateMessage))
const bot = computed(() => (msg.value.data ?? {}) as {nickname?: string, userid?: number})
const approveKind = computed(() => APPROVE_KINDS[type.value as keyof typeof APPROVE_KINDS])
const approveData = computed(() => (msg.value.data ?? {}) as ApproveData)
const tasks = computed(() => Array.isArray(msg.value.list) ? msg.value.list as {id: number, name: string}[] : [])

/** 通用文字：服务端存的中文原文 + 参数，按当前语言翻译 */
const contents = computed(() => templateLines(msg.value))
const mentions = computed(() => templateMentions(msg.value))

const onClick = useContentClick(() => message)

function download() {
    const url = str(msg.value.url)
    if (url) {
        openExternal(url)
    }
}
</script>

<template>
    <div class="message-template flex min-h-6 max-w-full flex-col justify-center px-0.5 text-[14px] leading-5" :class="{'is-self': self}" @click="onClick" @error.capture="onImageError">
        <MarkdownView v-if="markdown !== null" :text="markdown" :class="{'is-self': self}" />
        <div v-else-if="type === '/hello'">
            {{ $L('您好，我是机器人') }}：{{ bot.nickname }}，{{ $L('我的机器人ID是') }}：{{ bot.userid }}，{{ $L('你可以发送') }} <span class="mark-color mark-set">/help</span> {{ $L('查看我支持什么命令') }}。
        </div>
        <ApproveCard v-else-if="approveKind" :kind="approveKind" :data="approveData" :action="str(msg.action)" :finished="!!msg.is_finished" />
        <div v-else-if="type === 'task_list'">
            <p>{{ templateTitle(msg) }}</p>
            <p>&nbsp;</p>
            <p v-for="item in tasks" :key="item.id"><span class="mention task" :data-id="item.id">#{{ item.name }}</span></p>
        </div>
        <div v-else-if="type === 'file_download'">
            <p><b>{{ templateTitle(msg) }}</b></p>
            <p>&nbsp;</p>
            <p>{{ $L('文件名') }}: {{ str(msg.name) }}</p>
            <p>{{ $L('文件大小') }}: {{ formatSize(Number(msg.size) || 0) }}</p>
            <p class="mt-2.5"><DooButton type="warning" @click="download">{{ $L('立即下载') }}</DooButton></p>
        </div>
        <div v-else-if="type === 'content'">
            <p v-for="(item, index) in contents" :key="index" :style="item.style">
                <template v-if="index === 0">
                    <template v-for="mention in mentions" :key="mention.userid"><span class="mention" :class="mention.userid === user.userId ? 'me' : 'user'" :data-id="mention.userid">@{{ mention.nickname }}</span>{{ ' ' }}</template>
                </template>{{ item.content }}
            </p>
        </div>
        <div v-else-if="type.startsWith('/')">
            {{ $L('不支持的指令') }} <span class="warning-color">{{ type }}</span>，{{ $L('你可以发送') }} <span class="mark-color mark-set">/help</span> {{ $L('查看帮助菜单') }}。
        </div>
        <div v-else>{{ $L('未知的消息') }}</div>
    </div>
</template>
