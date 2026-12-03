<script setup lang="ts">
/**
 * 接龙消息：说明文字、例子、参与名单（超过 4 条时只显示前两条 + "...展开..." + 最后一条），底部"参与接龙"
 * - 展开状态只记在内存里（同旧版，刷新后收起）
 */
import {computed, reactive} from 'vue'
import {ChevronRight} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {useUserStore} from '@/user/store'
import {formatTextMessage} from '../text-format'
import type {DialogMessage} from '../types'
import './content.css'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

interface ChainItem {
    type?: string
    text?: string
}

/** 名单（含例子）超过这么多条才收起 */
const FOLD_OVER = 4
const FOLD_KEEP = 2

const unfolded = reactive(new Set<number>())

const user = useUserStore()
const msg = computed(() => message.msg ?? {})
const list = computed(() => Array.isArray(msg.value.list) ? msg.value.list as ChainItem[] : [])
const cases = computed(() => list.value.filter(item => item.type === 'case'))
const items = computed(() => list.value.filter(item => item.type !== 'case' && item.text))
const folded = computed(() => list.value.length > FOLD_OVER && !unfolded.has(message.id) && items.value.length > FOLD_KEEP + 1)
const html = computed(() => formatTextMessage(String(msg.value.text ?? ''), user.userId))
const actionClass = computed(() => self ? 'text-text' : 'text-success-text')
</script>

<template>
    <div class="text-[14px] leading-5">
        <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的富文本 -->
        <div class="message-text p-0.5" :class="{'is-self': self}" v-html="html" />
        <ul class="mt-5">
            <li v-for="(item, index) in cases" :key="`case-${index}`" class="mt-[5px]">{{ $L('[example_label].例') }} {{ item.text }}</li>
            <template v-for="(item, index) in items" :key="index">
                <li v-if="!folded || index < FOLD_KEEP || index === items.length - 1" class="mt-[5px]">{{ index + 1 }}. {{ item.text }}</li>
                <li v-else-if="index === FOLD_KEEP" class="mt-[5px]">
                    <span class="cursor-pointer" :class="actionClass" @click="unfolded.add(message.id)">...{{ $L('展开') }}...</span>
                </li>
            </template>
            <li class="mt-2.5 flex cursor-pointer items-center" :class="actionClass" @click="runCommand('dialog.wordChain', {dialogId: message.dialog_id, msgId: message.id})">
                {{ $L('参与接龙') }}
                <DooIcon :icon="ChevronRight" class="pl-0.5 text-[12px]" />
            </li>
        </ul>
    </div>
</template>
