<script setup lang="ts">
/**
 * 消息文件独立页 /single/file/msg/:msgId：调 dialog/msg/detail，文件按 file_mode 只读显示（见 AttachmentView）
 * - 长文本消息：标题"消息详情"，md 用消息 Markdown 渲染，否则按文本消息格式显示
 * - 失败报错，Electron 下确定后关闭窗口
 * - 登记文件名，AI 助手页面标签用
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {setPageName} from '@/ai/page-names'
import {get} from '@/api/client'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {formatTextMessage} from '@/dialog/text-format'
import '@/dialog/views/content.css'
import {$L} from '@/i18n'
import {isElectron} from '@/platform/env'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useUserStore} from '@/user/store'
import AttachmentView from './AttachmentView.vue'
import type {AttachmentDetail} from './single'

interface MessageDetail extends AttachmentDetail {
    id: number
    type: string
    msg: {name?: string, ext?: string}
}

const route = useRoute()
const user = useUserStore()
const msgId = computed(() => routeId(route.params.msgId))

const {data: detail, spinning} = useSingleLoad(msgId, async () => {
    const {data} = await get<MessageDetail>('dialog/msg/detail', {msg_id: msgId.value})
    setPageName(`message_file:${data.id}`, data.type === 'longtext' ? $L('消息详情') : data.msg.name)
    return data
}, {closeOnError: isElectron})

const name = computed(() => detail.value?.msg.name ?? '')
const longText = computed(() => detail.value?.type === 'longtext' ? detail.value.content ?? {} : null)

usePageTitle(() => detail.value?.type === 'longtext' ? $L('消息详情') : name.value)

async function loadUpdateAt() {
    const {data} = await get<{id: number, update_at: string}>('dialog/msg/detail', {msg_id: msgId.value, only_update_at: 'yes'})
    return data
}
</script>

<template>
    <main class="relative h-dvh bg-surface">
        <template v-if="detail">
            <div v-if="longText" class="size-full overflow-auto p-4 select-text">
                <MarkdownView v-if="longText.type === 'md'" :text="longText.content ?? ''" />
                <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的文本消息 -->
                <div v-else class="message-text" v-html="formatTextMessage(longText.content ?? '', user.userId)" />
            </div>
            <AttachmentView
                v-else-if="detail.type === 'file'"
                :detail
                :name
                :ext="detail.msg.ext ?? ''"
                :office-url="`dialog/msg/download/?msg_id=${detail.id}`"
                :load-update-at
            />
            <div v-else class="flex size-full items-center justify-center text-text-3">{{ $L('不支持单独查看此消息') }}</div>
        </template>
        <div v-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
