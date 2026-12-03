<script setup lang="ts">
/**
 * 可上滑关闭的包裹层（轻提示、通知用）：跟手上移，拖够或上甩即飞出并发 dismiss，跟手期间发 hold / release（暂停、继续计时）
 */
import {useTemplateRef} from 'vue'
import {useSwipeDismiss} from '../swipe'

const emit = defineEmits<{
    dismiss: []
    hold: []
    release: []
}>()

const root = useTemplateRef('root')
let holding = false
let dismissed = false

function hold() {
    if (!holding) {
        holding = true
        emit('hold')
    }
}

function release() {
    if (holding) {
        holding = false
        emit('release')
    }
}

function onTouchStart() {
    dismissed = false
    hold()
}

function onTouchEnd() {
    if (!dismissed) {
        release()
    }
}

useSwipeDismiss(root, {
    direction: 'up',
    onStart: hold,
    onCancel: release,
    onDismiss: () => {
        dismissed = true
        holding = false
        // 从松手的位置接着往上飞出，外层离场动画同时淡出
        const el = root.value
        if (el) {
            el.style.transition = 'transform 0.25s ease-out'
            el.style.transform = `translate3d(0, ${-(el.getBoundingClientRect().bottom + 8)}px, 0)`
        }
        emit('dismiss')
    },
})
</script>

<template>
    <div ref="root" @touchstart.passive="onTouchStart" @touchend="onTouchEnd" @touchcancel="onTouchEnd">
        <slot />
    </div>
</template>
