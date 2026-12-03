<script setup lang="ts">
/**
 * 会议最小化后的悬浮球：显示"会议中"和麦克风 / 摄像头状态，可拖动（松手贴到最近的左右边），点一下恢复会议画面
 * - 初始在右下角（离底 100px）；位置在本次页面里记住，下次最小化还在原处
 * - 盖在所有层和 AI 浮动按钮上面（两者默认都在右下角），有新层入栈时跟着升
 */
import {onMounted, onScopeDispose, ref, useTemplateRef} from 'vue'
import {useEventListener} from '@vueuse/core'
import {Mic, MicOff, Video, VideoOff} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {aboveLayers, onLayerPush} from '@/ui/layer/stack'

defineProps<{
    audio: boolean
    video: boolean
}>()

const emit = defineEmits<{
    click: []
}>()

const DISTANCE_BOTTOM = 100
const MOVE_THRESHOLD = 4

const ball = useTemplateRef<HTMLElement>('ball')
const position = ref(lastPosition ?? {left: 0, top: 0})
// AI 浮动按钮取 aboveLayers()，再高一级压住它
const zIndex = ref(aboveLayers() + 1)
let drag: {x: number, y: number, left: number, top: number, moved: boolean} | null = null

function clamp(left: number, top: number) {
    const el = ball.value
    const width = el?.offsetWidth ?? 0
    const height = el?.offsetHeight ?? 0
    return {
        left: Math.min(Math.max(left, 0), window.innerWidth - width),
        top: Math.min(Math.max(top, 0), window.innerHeight - height),
    }
}

function snap() {
    const width = ball.value?.offsetWidth ?? 0
    const {top} = clamp(position.value.left, position.value.top)
    const left = position.value.left + width / 2 > window.innerWidth / 2 ? window.innerWidth - width : 0
    position.value = {left, top}
    lastPosition = position.value
}

onMounted(() => {
    if (!lastPosition) {
        const el = ball.value!
        position.value = clamp(window.innerWidth - el.offsetWidth, window.innerHeight - el.offsetHeight - DISTANCE_BOTTOM)
    }
    snap()
})

function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) {
        return
    }
    drag = {x: event.clientX, y: event.clientY, ...position.value, moved: false}
    ball.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
    if (!drag) {
        return
    }
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < MOVE_THRESHOLD) {
        return
    }
    drag.moved = true
    position.value = clamp(drag.left + dx, drag.top + dy)
}

function onPointerUp() {
    if (!drag) {
        return
    }
    const moved = drag.moved
    drag = null
    if (moved) {
        snap()
    } else {
        emit('click')
    }
}

onScopeDispose(onLayerPush(() => {
    zIndex.value = aboveLayers() + 1
}))

useEventListener(window, 'resize', snap)
</script>

<script lang="ts">
let lastPosition: {left: number, top: number} | null = null
</script>

<template>
    <Teleport to="body">
        <div
            ref="ball"
            class="pointer-events-auto fixed flex cursor-pointer touch-none items-center gap-1 rounded-sm bg-surface-overlay px-3 py-1.5 whitespace-nowrap text-text shadow-sm select-none"
            :style="{left: `${position.left}px`, top: `${position.top}px`, zIndex}"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
        >
            <component :is="audio ? Mic : MicOff" class="size-5" />
            <component :is="video ? Video : VideoOff" class="size-5" />
            <span class="pl-1">{{ $L('会议中') }}</span>
        </div>
    </Teleport>
</template>
