<script setup lang="ts">
/**
 * 拖动改尺寸的细条：按住左键拖动，v-model 是尺寸（像素）
 * - direction：horizontal 左右拖改宽度，vertical 上下拖改高度
 * - reverse：往左 / 往上拖变大（细条在元素左边 / 上边时）
 * - 只响应鼠标（触屏不拖）；拖动期间盖一层全屏透明层，鼠标移到 iframe 上也不丢事件
 */
import {ref} from 'vue'
import {useEventListener} from '@vueuse/core'

const {min = 0, max = 0, direction = 'horizontal', reverse = false, beforeResize} = defineProps<{
    min?: number
    /** 0 表示不限 */
    max?: number
    direction?: 'horizontal' | 'vertical'
    reverse?: boolean
    /** 按下时调用，可先把百分比尺寸换算成像素并返回，作为拖动的起始尺寸（v-model 要等重新渲染才拿到新值） */
    beforeResize?: () => number | void
}>()

const size = defineModel<number>({required: true})

const emit = defineEmits<{
    /** 拖动开始 / 结束 */
    resizing: [active: boolean]
}>()

const resizing = ref(false)
let start = 0
let startSize = 0

function onPointerdown(event: PointerEvent) {
    if (event.button !== 0 || event.pointerType === 'touch') {
        return
    }
    event.preventDefault()
    start = direction === 'horizontal' ? event.clientX : event.clientY
    startSize = beforeResize?.() ?? size.value
    resizing.value = true
    emit('resizing', true)
}

useEventListener(document, 'pointermove', (event: PointerEvent) => {
    if (!resizing.value) {
        return
    }
    const diff = (direction === 'horizontal' ? event.clientX : event.clientY) - start
    let value = reverse ? startSize - diff : startSize + diff
    if (min > 0) {
        value = Math.max(min, value)
    }
    if (max > 0) {
        value = Math.min(max, value)
    }
    size.value = value
})

useEventListener(document, 'pointerup', () => {
    if (resizing.value) {
        resizing.value = false
        emit('resizing', false)
    }
})
</script>

<template>
    <div
        :class="direction === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'"
        @pointerdown="onPointerdown"
    >
        <div
            v-if="resizing"
            class="fixed inset-0 z-[99999]"
            :class="direction === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'"
        />
    </div>
</template>
