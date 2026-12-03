<script setup lang="ts">
/**
 * 消息正文：按消息类型分发到各自的渲染组件
 * - 没有对应组件的：还没发出去（本地临时消息）显示发送中 / 失败，否则显示"未知的消息"
 */
import {$L} from '@/i18n'
import type {DialogMessage} from '../types'
import FileContent from './FileContent.vue'
import LoadContent from './LoadContent.vue'
import LocationContent from './LocationContent.vue'
import LongTextContent from './LongTextContent.vue'
import MeetingContent from './MeetingContent.vue'
import MergeForwardContent from './MergeForwardContent.vue'
import RecordContent from './RecordContent.vue'
import TemplateContent from './TemplateContent.vue'
import TextContent from './TextContent.vue'
import VoteContent from './VoteContent.vue'
import WordChainContent from './WordChainContent.vue'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()
</script>

<template>
    <TextContent v-if="message.type === 'text'" :message="message" :self="self" />
    <FileContent v-else-if="message.type === 'file'" :message="message" />
    <RecordContent v-else-if="message.type === 'record'" :message="message" :self="self" />
    <LocationContent v-else-if="message.type === 'location'" :message="message" />
    <MeetingContent v-else-if="message.type === 'meeting'" :message="message" :self="self" />
    <WordChainContent v-else-if="message.type === 'word-chain'" :message="message" :self="self" />
    <VoteContent v-else-if="message.type === 'vote'" :message="message" :self="self" />
    <MergeForwardContent v-else-if="message.type === 'merge-forward'" :message="message" />
    <LongTextContent v-else-if="message.type === 'longtext'" :message="message" :self="self" />
    <TemplateContent v-else-if="message.type === 'template'" :message="message" :self="self" />
    <LoadContent v-else-if="!message.created_at" :error="message.error === true" />
    <div v-else class="text-[14px] leading-5 underline">{{ $L('未知的消息') }}</div>
</template>
