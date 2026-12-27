<script setup lang="ts">
/**
 * 图片 / 视频查看器：接 media.preview 命令，挂在 App 根上（独立页也能用）
 * - Electron：交给原生媒体查看器；App：交给原生图片画廊 / 视频播放（都最多传 50 张，见 preview.ts）
 * - 其他：列表里有 mp4 时播放视频；触屏用滑动查看器，否则用桌面查看器
 * - Esc、返回手势关闭
 * - 挂在 body 上：弹窗打开时 body 不接收指针事件，查看器自己打开（触屏的见 ImageSwipe）
 */
import {computed, nextTick, onScopeDispose, shallowRef, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {X} from 'lucide-vue-next'
import {languageName} from '@/i18n'
import {appSend} from '@/platform/app'
import {electronSend} from '@/platform/electron'
import {isApp, isElectron} from '@/platform/env'
import {registerCommand} from '@/shell/commands'
import {useLayer} from '@/ui/layer/stack'
import {useTouch} from '@/ui/viewport'
import {windowState} from '@/app/window-state'
import ImageSwipe from './ImageSwipe.vue'
import ImageView from './ImageView.vue'
import {isVideo, nativeWindow, normalizePreview} from './preview'
import type {MediaItem} from '@/shell/commands'

const state = shallowRef<{index: number, list: MediaItem[]} | null>(null)
const open = computed(() => !!state.value)
const video = computed(() => state.value?.list.find(item => isVideo(item.src)))
const touch = useTouch()
const swipe = useTemplateRef('swipe')
const viewer = useTemplateRef('viewer')
let prevFocus: HTMLElement | null = null

const {zIndex, onEscape} = useLayer(open, {onBack: close})

// 桌面 / 视频查看器打开时接管键盘焦点（确保从微应用 / 文件 iframe 唤起时 Esc、方向键、空格立即生效）；
// 关闭时仅当焦点仍在查看器内或已落回 body 时才归还给原触发元素（触屏 ImageSwipe 不记录焦点，避免误弹软键盘）
watch(open, value => {
    if (value) {
        void nextTick(() => {
            viewer.value?.focus({preventScroll: true})
        })
    } else {
        const target = prevFocus
        prevFocus = null
        const active = document.activeElement
        const ownsFocus = !active || active === document.body || active === viewer.value || !!viewer.value?.contains(active)
        if (ownsFocus && target?.isConnected) {
            target.focus({preventScroll: true})
        }
    }
})
onScopeDispose(() => {
    prevFocus = null
})

/** 视频按原始尺寸，超出窗口时等比缩小；没有尺寸时由 max-w / max-h 限制 */
const videoSize = computed(() => {
    let {width, height} = video.value ?? {width: 0, height: 0}
    if (!(width > 0 && height > 0)) {
        return {}
    }
    if (width > windowState.width) {
        height = height * windowState.width / width
        width = windowState.width
    }
    if (height > windowState.height) {
        width = width * windowState.height / height
        height = windowState.height
    }
    return {width, height}
})

function openNative(index: number, list: MediaItem[]) {
    const videoPath = list.find(item => isVideo(item.src))?.src
    if (videoPath) {
        if (isElectron) {
            electronSend('openMediaViewer', {type: 'video', lang: languageName, video: videoPath})
        } else {
            appSend('videoPreview', {language: languageName, path: videoPath})
        }
        return
    }
    const {paths, position} = nativeWindow(list.map(item => item.src), index)
    if (isElectron) {
        electronSend('openMediaViewer', {type: 'image', lang: languageName, currentIndex: position, images: paths})
    } else {
        appSend('picturePreview', {language: languageName, position, paths})
    }
}

function close() {
    if (swipe.value && !video.value) {
        swipe.value.close()
    } else {
        state.value = null
    }
}

useEventListener(document, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        onEscape(event)
    }
})

onScopeDispose(registerCommand('media.preview', ({index, list}) => {
    const data = normalizePreview(index, list)
    if (data.list.length === 0) {
        return
    }
    if (isElectron || isApp) {
        openNative(data.index, data.list)
    } else {
        // 仅在渲染桌面 / 视频查看器时，先于 useLayer blur 捕获当前焦点（触屏 ImageSwipe 不接管焦点，避免关图后误弹软键盘）
        const usesSwipe = touch.value && !data.list.some(item => isVideo(item.src))
        if (!state.value && !usesSwipe) {
            prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }
        state.value = data
    }
}))
</script>

<template>
    <Teleport v-if="state" to="body">
        <ImageSwipe v-if="touch && !video" ref="swipe" :list="state.list" :initial-index="state.index" @closed="state = null" />
        <!-- pointer-events-auto：弹窗打开时 body 不接收指针事件，挂在 body 上的查看器要自己打开，否则点不中 -->
        <div v-else ref="viewer" tabindex="-1" class="pointer-events-auto fixed inset-0 outline-none" :style="{zIndex}">
            <div v-if="video" class="fixed inset-0 flex items-center justify-center backdrop-blur-[4px]">
                <video :src="video.src" :width="videoSize.width" :height="videoSize.height" class="max-h-full max-w-full" controls autoplay />
            </div>
            <ImageView v-else :list="state.list" :initial-index="state.index" />
            <a class="absolute top-10 right-10 z-3 flex size-10 cursor-pointer items-center justify-center rounded-full bg-viewer-control text-[26px] text-on-accent [@media(max-width:640px)]:top-6 [@media(max-width:640px)]:right-6" @click="state = null">
                <DooIcon :icon="X" :stroke-width="1.5" />
            </a>
        </div>
    </Teleport>
</template>
