<script setup lang="ts">
/**
 * 编辑器选区旁浮动 AI 快捷胶囊栏
 * - 供 OfficeEditor、RichEditor、MarkdownEditor、CodeEditor、MindEditor、DrawioEditor 统一复用
 * - 自动按可用边界左右居中防裁切、顶部空间不足时自动翻到选区下方
 * - 使用 @mousedown.prevent 保持编辑器选区不因点击按钮而丢失
 */
import {computed, useTemplateRef} from 'vue'
import {Sparkles} from 'lucide-vue-next'

export interface SelectionAnchor {
    x: number
    topY: number
    bottomY: number
    bounds: {left: number, top: number, right: number, bottom: number}
}

export interface SelectionAiAction {
    id: string
    label: string
    prompt?: string
    autoSend?: boolean
}

const {
    visible,
    anchor,
    actions,
    fixed = false,
    zIndex = 60,
} = defineProps<{
    visible: boolean
    anchor: SelectionAnchor | null
    actions: SelectionAiAction[]
    /** true 时挂载到 body 并按视口 fixed 定位（适合全屏弹窗或有 overflow 裁切的容器） */
    fixed?: boolean
    zIndex?: number
}>()

const emit = defineEmits<{
    select: [action: SelectionAiAction]
}>()

const barRef = useTemplateRef<HTMLElement>('bar')

const barStyle = computed(() => {
    if (!anchor) {
        return {}
    }
    const pad = 12
    const measuredW = barRef.value?.offsetWidth || Math.min(360, Math.max(180, actions.length * 74 + 24))
    const halfW = measuredW / 2
    const leftBound = anchor.bounds.left + pad
    const rightBound = anchor.bounds.right - pad
    const minX = leftBound + halfW
    const maxX = Math.max(minX, rightBound - halfW)
    const cx = Math.min(Math.max(anchor.x, minX), maxX)
    const barH = barRef.value?.offsetHeight || 34
    const gap = 10
    const preferAbove = anchor.topY - barH - gap >= anchor.bounds.top + 8
    const top = preferAbove
        ? Math.max(anchor.bounds.top + 8, anchor.topY - barH - gap)
        : Math.min(anchor.bounds.bottom - barH - 8, anchor.bottomY + gap)
    return {
        left: `${Math.round(cx)}px`,
        top: `${Math.round(top)}px`,
        zIndex,
    }
})
</script>

<template>
    <Teleport to="body" :disabled="!fixed">
        <div
            v-if="visible && anchor && actions.length > 0"
            ref="bar"
            data-selection-ai-bar
            class="-translate-x-1/2 flex items-center gap-0.5 rounded-full border border-border bg-surface-overlay px-1.5 py-1 text-xs text-text select-none"
            :class="fixed ? 'fixed' : 'absolute'"
            :style="barStyle"
            @mousedown.prevent
        >
            <template v-for="(item, idx) in actions" :key="item.id">
                <span v-if="idx === 1" class="mx-0.5 h-3.5 w-px bg-separator" />
                <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 whitespace-nowrap transition-colors cursor-pointer"
                    :class="idx === 0 ? 'font-medium text-primary-text hover:bg-primary-soft' : 'text-text hover:bg-fill-hover'"
                    @click="emit('select', item)"
                >
                    <Sparkles v-if="idx === 0" class="size-3.5 shrink-0" />
                    <span>{{ item.label }}</span>
                </button>
            </template>
        </div>
    </Teleport>
</template>
