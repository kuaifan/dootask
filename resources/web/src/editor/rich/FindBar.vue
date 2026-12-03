<script setup lang="ts">
/**
 * 查找替换条（工具栏下方）：输入即查找并高亮，回车 / ↓ 下一个，Shift + 回车 / ↑ 上一个，显示"第几个 / 共几个"；替换、全部替换；Esc 或 × 关闭（清掉高亮）
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef} from 'vue'
import type {Editor} from '@tiptap/core'
import {ChevronDown, ChevronUp, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {findState} from './find'

const {editor, version} = defineProps<{
    editor: Editor
    version: number
}>()

const emit = defineEmits<{
    close: []
}>()

const input = useTemplateRef<{focus: () => void}>('input')
const term = ref(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to))
const replacement = ref('')

const state = computed(() => {
    void version
    return findState(editor)
})

const count = computed(() => state.value.matches.length)

function search() {
    editor.commands.setFind(term.value)
}

function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        // 只关查找条，不让全屏弹窗跟着收起
        event.preventDefault()
        event.stopPropagation()
        emit('close')
    } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        if (event.shiftKey) {
            editor.commands.findPrev()
        } else {
            editor.commands.findNext()
        }
    }
}

onMounted(() => {
    search()
    void nextTick(() => input.value?.focus())
})

onBeforeUnmount(() => {
    if (!editor.isDestroyed) {
        editor.commands.setFind('')
    }
})
</script>

<template>
    <div class="flex flex-wrap items-center gap-2 border-b border-separator px-3 py-1.5" @keydown="onKeydown">
        <DooInput ref="input" v-model="term" class="w-50!" size="small" :placeholder="$L('查找')" clearable @update:model-value="search">
            <template #suffix>
                <span class="text-[12px] whitespace-nowrap text-text-3">{{ count > 0 ? `${state.current + 1}/${count}` : term ? '0/0' : '' }}</span>
            </template>
        </DooInput>
        <div class="flex items-center">
            <button v-tooltip="$L('上一个')" type="button" class="flex size-7 items-center justify-center rounded text-text-2 hover:bg-fill-hover disabled:opacity-40" :disabled="count === 0" @click="editor.commands.findPrev()">
                <DooIcon :icon="ChevronUp" />
            </button>
            <button v-tooltip="$L('下一个')" type="button" class="flex size-7 items-center justify-center rounded text-text-2 hover:bg-fill-hover disabled:opacity-40" :disabled="count === 0" @click="editor.commands.findNext()">
                <DooIcon :icon="ChevronDown" />
            </button>
        </div>
        <DooInput v-model="replacement" class="w-50!" size="small" :placeholder="$L('替换为')" />
        <DooButton size="small" :disabled="count === 0" @click="editor.commands.replaceCurrent(replacement)">{{ $L('替换') }}</DooButton>
        <DooButton size="small" :disabled="count === 0" @click="editor.commands.replaceAll(replacement)">{{ $L('全部替换') }}</DooButton>
        <button type="button" class="ml-auto flex size-7 items-center justify-center rounded text-text-3 hover:bg-fill-hover" @click="emit('close')">
            <DooIcon :icon="X" />
        </button>
    </div>
</template>
