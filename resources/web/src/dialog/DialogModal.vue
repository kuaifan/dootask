<script setup lang="ts">
/**
 * 会话浮窗（横屏、不在消息页时打开会话）：
 * - 无遮罩单实例自由浮窗：不挡底层页面操作，点浮窗自身或再次打开会话时置顶
 * - 标题栏空白处拖动、双击或点按钮切换最大化 / 还原、8 方向缩放（420×460 起，默认 580×620），位置与尺寸存 IDB
 * - 打开时有点击起点则从点击处放大飞出，否则从浮窗中心柔和弹出；关闭时若原触发元素仍在视口内可见则缩回原位，否则原地柔和淡出
 * - Esc / 返回手势先退出最大化，再关闭浮窗
 */
import {computed, nextTick, onScopeDispose, useTemplateRef} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {resolveOriginRect} from '@/app/click-origin'
import {idbGet, idbSet} from '@/storage/idb'
import {RESIZE_HANDLES, useFloatingWindow, type FloatingPosition, type FloatingSize} from '@/ui/floating-window'
import DialogWindow from './DialogWindow.vue'
import {closeDialog, currentDialog, dialogModalOpen, dialogModalOrigin, onDialogModalRaise} from './open'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** JSON：{x, y, fromRight, fromBottom} */
        'dialogFloat.position': string
        /** JSON：{width, height} */
        'dialogFloat.size': string
    }
}

const MIN_SIZE: FloatingSize = {width: 420, height: 460}
const DEFAULT_SIZE: FloatingSize = {width: 580, height: 620}

const windowEl = useTemplateRef<HTMLElement>('windowEl')
const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const locateMsg = computed(() => ({id: currentDialog.msgId, seq: currentDialog.seq}))

function parse<T>(raw: string | undefined): Partial<T> | null {
    try {
        const value: unknown = raw ? JSON.parse(raw) : null
        return value && typeof value === 'object' ? value as Partial<T> : null
    } catch {
        return null
    }
}

const {zIndex, fullscreen, moving, ready, style, onDragStart, onResizeStart, toggleFullscreen, raiseToTop, ensureLoaded} = useFloatingWindow({
    open: dialogModalOpen,
    element: windowEl,
    min: MIN_SIZE,
    defaultSize: DEFAULT_SIZE,
    defaultPosition: 'center',
    async load() {
        const [savedSize, savedPosition] = await Promise.all([
            idbGet('dialogFloat.size'),
            idbGet('dialogFloat.position'),
        ])
        return {
            size: parse<FloatingSize>(savedSize),
            position: parse<FloatingPosition>(savedPosition),
        }
    },
    save({position, size}) {
        void idbSet('dialogFloat.position', JSON.stringify(position))
        void idbSet('dialogFloat.size', JSON.stringify(size))
    },
    onClose: closeDialog,
})

// ==================== 打开 / 关闭动画 ====================

let activeAnimation: Animation | null = null

/** 有点击起点时从点击处放大飞出；关闭时若原触发元素仍在视口内可见则缩回原位，否则原地微缩淡出 */
function animateWindow(el: Element, show: boolean, done: () => void) {
    if (show && !ready.value) {
        void ensureLoaded().then(() => nextTick()).then(() => {
            if (!dialogModalOpen.value) {
                done()
                return
            }
            animateWindow(el, show, done)
        })
        return
    }
    activeAnimation?.cancel()
    const anchor = fullscreen.value || reducedMotion.value
        ? null
        : show
            ? dialogModalOrigin.value
            : resolveOriginRect(dialogModalOrigin.value)
    let frames: Keyframe[]
    let duration: number
    if (anchor) {
        const rect = el.getBoundingClientRect()
        const dx = anchor.x - (rect.left + rect.width / 2)
        const dy = anchor.y - (rect.top + rect.height / 2)
        frames = [
            {transform: `translate(${dx}px, ${dy}px) scale(0.1)`, opacity: 0},
            {transform: 'none', opacity: 1},
        ]
        if (!show) {
            frames.reverse()
        }
        duration = show ? 320 : 220
    } else if (reducedMotion.value) {
        frames = show ? [{opacity: 0}, {opacity: 1}] : [{opacity: 1}, {opacity: 0}]
        duration = show ? 200 : 160
    } else {
        frames = show
            ? [{transform: 'scale(0.92)', opacity: 0}, {transform: 'none', opacity: 1}]
            : [{transform: 'none', opacity: 1}, {transform: 'scale(0.92)', opacity: 0}]
        duration = show ? 200 : 180
    }
    const animation = el.animate(frames, {
        duration,
        easing: show ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
    })
    activeAnimation = animation
    animation.onfinish = () => {
        if (activeAnimation === animation) {
            activeAnimation = null
        }
        // 打开动画播完撤掉 transform，避免影响拖动缩放与内部定位
        if (show) {
            animation.cancel()
        }
        done()
    }
}

onScopeDispose(() => activeAnimation?.cancel())
onScopeDispose(onDialogModalRaise(raiseToTop))
</script>

<template>
    <Teleport to="body">
        <!-- 拖动 / 缩放期间铺一层透明拦截膜，防止指针滑入底层 iframe 后丢失 pointerup -->
        <div v-if="dialogModalOpen && moving" class="fixed inset-0 cursor-move select-none" :style="{zIndex: zIndex - 1}" />
        <Transition :css="false" @enter="(el, done) => animateWindow(el, true, done)" @leave="(el, done) => animateWindow(el, false, done)">
            <div
                v-if="dialogModalOpen"
                ref="windowEl"
                class="pointer-events-auto fixed flex flex-col overflow-hidden rounded-2xl bg-surface shadow-lg"
                :class="[
                    fullscreen && 'inset-3',
                    !ready && 'opacity-0',
                    moving && 'select-none',
                ]"
                :style="style"
            >
                <DialogWindow
                    v-if="currentDialog.id > 0"
                    :dialog-id="currentDialog.id"
                    :locate-msg="locateMsg"
                    closable
                    draggable
                    :maximized="fullscreen"
                    class="flex-1"
                    @close="closeDialog"
                    @toggle-maximize="toggleFullscreen"
                    @drag-start="onDragStart"
                />
                <template v-if="!fullscreen">
                    <div
                        v-for="handle in RESIZE_HANDLES"
                        :key="handle.direction"
                        class="absolute z-10"
                        :class="handle.class"
                        @pointerdown="onResizeStart($event, handle.direction)"
                    />
                </template>
            </div>
        </Transition>
    </Teleport>
</template>
