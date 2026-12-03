<script setup lang="ts">
/**
 * AI 回复正文：任务列表段显示为任务列表卡，其余按 Markdown 显示
 * - 生成中：最后一段 Markdown 修补末尾没写完的语法（见 markdown.ts）
 */
import {computed} from 'vue'
import type {DootaskLinkType} from '@/app/dootask-link'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import AiCard from './cards/AiCard.vue'
import {repairMarkdownTail, splitTaskLists} from './markdown'
import type {CardPart} from './protocol'

const {text, live = false, beforeNavigate} = defineProps<{
    text: string
    live?: boolean
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const segments = computed(() => {
    const list = splitTaskLists(text, live)
    const last = list.length - 1
    return list.map((segment, index) => {
        if (segment.type === 'tasks') {
            const card: CardPart = {type: 'card', id: `tasks:${index}`, card: 'task_list', title: segment.title, data: {tasks: segment.tasks}}
            return {key: card.id, card, text: ''}
        }
        return {key: `md:${index}`, card: null, text: live && index === last ? repairMarkdownTail(segment.text) : segment.text}
    })
})
</script>

<template>
    <div class="flex flex-col gap-2.5">
        <template v-for="segment in segments" :key="segment.key">
            <AiCard v-if="segment.card" :part="segment.card" :context="{canAct: false}" :before-navigate="beforeNavigate" />
            <MarkdownView v-else :text="segment.text" :before-navigate="beforeNavigate" />
        </template>
    </div>
</template>

<style scoped>
/* AI 回复铺在白底（surface）上，默认代码块底色与之相同看不出块；改用半透明填充色，白底、灰底气泡上都可见 */
.markdown-body :deep(pre) {
    background-color: var(--color-fill);
}

.markdown-body :deep(code.hljs) {
    background-color: transparent;
}
</style>
