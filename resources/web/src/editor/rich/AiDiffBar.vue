<script setup lang="ts">
/**
 * AI 原地 Diff 审阅栏（挂在 RichEditor 工具栏下方，有待审阅建议时自动出现）
 * - 支持一键「全部接受」或「全部拒绝」，也可在正文里原地逐条点 ✓ / ✕
 */
import {computed} from 'vue'
import type {Editor} from '@tiptap/core'
import {Check, Sparkles, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {aiDiffState} from './ai-diff'

const {editor, version} = defineProps<{
    editor: Editor
    /** 随编辑器事务递增，触发重新读取插件状态 */
    version: number
}>()

const state = computed(() => {
    void version
    return aiDiffState(editor)
})
const count = computed(() => state.value.items.length)
</script>

<template>
    <div
        v-if="count > 0"
        class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-separator bg-primary/5 px-4 py-1.5 text-[13px] text-text"
    >
        <div class="flex items-center gap-1.5">
            <DooIcon :icon="Sparkles" class="shrink-0 text-primary" />
            <span>{{ $L('AI 建议修改（共 (*) 处）', count) }}</span>
        </div>
        <div class="flex items-center gap-2">
            <DooButton size="small" type="primary" :icon="Check" @click="editor.commands.acceptAllAiDiffs()">
                {{ $L('全部接受') }}
            </DooButton>
            <DooButton size="small" :icon="X" @click="editor.commands.rejectAllAiDiffs()">
                {{ $L('全部拒绝') }}
            </DooButton>
        </div>
    </div>
</template>
