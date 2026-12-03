<script setup lang="ts">
/**
 * 长文本消息：显示截断后的正文（Markdown 或富文本），底部"查看详情"在内置窗口打开全文
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useUserStore} from '@/user/store'
import {useContentClick} from '../content-click'
import {onImageError} from '../image-failed'
import {downloadMessageFile} from '../message-file'
import {formatTextMessage} from '../text-format'
import type {DialogMessage} from '../types'
import './content.css'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const user = useUserStore()
const text = computed(() => typeof message.msg?.text === 'string' ? message.msg.text : '')
const markdown = computed(() => message.msg?.type === 'md')
const html = computed(() => markdown.value ? '' : formatTextMessage(text.value, user.userId))
const onClick = useContentClick(() => message)
</script>

<template>
    <div>
        <MarkdownView v-if="markdown" :text="text" :class="{'is-self': self}" @click="onClick" @error.capture="onImageError" />
        <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的富文本 -->
        <div v-else class="message-text p-0.5" :class="{'is-self': self}" @click="onClick" @error.capture="onImageError" v-html="html" />
        <div class="mt-3 flex border-t border-separator">
            <span class="-mb-2.5 flex-1 cursor-pointer p-3 text-center text-[14px]" @click="downloadMessageFile(message)">{{ $L('查看详情') }}</span>
        </div>
    </div>
</template>
