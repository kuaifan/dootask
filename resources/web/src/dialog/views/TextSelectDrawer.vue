<script setup lang="ts">
/**
 * 选择复制（消息菜单）：右侧抽屉里显示消息文字，可自由选中复制
 * - Markdown 消息分"预览 / 原文"两页，复制全部按当前页（预览页复制显示的文字）
 */
import {ref, watch} from 'vue'
import {Copy} from 'lucide-vue-next'
import {copyText} from '@/app/copy'
import {$L} from '@/i18n'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'

const {text, source} = defineProps<{
    /** 气泡里显示的文字 */
    text: string
    /** Markdown 原文（仅 Markdown 消息） */
    source: string
}>()

const open = defineModel<boolean>('open', {default: false})
const tab = ref<'preview' | 'source'>('preview')

watch(open, value => {
    if (value) {
        tab.value = 'preview'
    }
})

const PRE_CLASS = 'm-0 px-5 pt-4 pb-6 font-[inherit] text-[15px] leading-[1.7] break-words whitespace-pre-wrap text-text select-text'
</script>

<template>
    <DooDrawer v-model:open="open" :size="600">
        <template #title>{{ $L('选择复制') }}</template>
        <div class="flex h-full flex-col">
            <DooTabs v-if="source" v-model="tab" class="min-h-0 flex-1 [&>[role=tablist]]:mb-0 [&>[role=tablist]]:px-5">
                <DooTabPane name="preview" :label="$L('预览')" class="h-full overflow-auto px-5 pt-4 pb-6 select-text">
                    <MarkdownView :text="source" />
                </DooTabPane>
                <DooTabPane name="source" :label="$L('原文')" class="h-full overflow-auto">
                    <pre :class="PRE_CLASS">{{ source }}</pre>
                </DooTabPane>
            </DooTabs>
            <div v-else class="min-h-0 flex-1 overflow-auto border-t border-separator">
                <pre :class="PRE_CLASS">{{ text }}</pre>
            </div>
            <div class="mx-5 mt-3 mb-[18px] shrink-0">
                <DooButton type="primary" size="large" block :icon="Copy" @click="copyText(source && tab === 'source' ? source : text)">{{ $L('复制全部') }}</DooButton>
            </div>
        </div>
    </DooDrawer>
</template>
