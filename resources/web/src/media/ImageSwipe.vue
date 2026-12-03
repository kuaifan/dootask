<script setup lang="ts">
/**
 * 触屏图片查看器（PhotoSwipe）：左右滑动切换，双指缩放、拖动
 * - 没有宽高的图片先按窗口大小占位，加载完按真实尺寸重排，同样能缩放
 * - Esc / 返回由外层（MediaViewer）处理：close() 关闭，关完发 closed
 */
import {onBeforeUnmount, onMounted} from 'vue'
import PhotoSwipe, {type SlideData} from 'photoswipe'
import 'photoswipe/style.css'
import {aboveLayers} from '@/ui/layer/stack'
import type {MediaItem} from '@/shell/commands'

const {list, initialIndex} = defineProps<{
    list: MediaItem[]
    initialIndex: number
}>()

const emit = defineEmits<{
    closed: []
}>()

/** 宽高要等加载完才知道的图片序号 */
const unsized = new Set<number>()
const dataSource: SlideData[] = list.map((item, i) => {
    if (item.width > 0 && item.height > 0) {
        return {src: item.src, width: item.width, height: item.height}
    }
    unsized.add(i)
    return {src: item.src, width: window.innerWidth, height: window.innerHeight}
})

let pswp: PhotoSwipe | null = null

onMounted(() => {
    pswp = new PhotoSwipe({
        dataSource,
        index: initialIndex,
        escKey: false,
        showHideAnimationType: 'none',
    })
    pswp.on('loadComplete', ({content, isError}) => {
        const image = content.element
        if (isError || !unsized.has(content.index) || !(image instanceof HTMLImageElement) || !image.naturalWidth) {
            return
        }
        unsized.delete(content.index)
        Object.assign(dataSource[content.index]!, {width: image.naturalWidth, height: image.naturalHeight})
        pswp?.refreshSlideContent(content.index)
    })
    pswp.on('destroy', () => {
        pswp = null
        emit('closed')
    })
    pswp.init()
    pswp.element?.style.setProperty('--pswp-root-z-index', String(aboveLayers()))
    // 弹窗打开时 body 不接收指针事件，挂在 body 上的查看器要自己打开，否则滑不动、点不中
    pswp.element?.style.setProperty('pointer-events', 'auto')
})

onBeforeUnmount(() => pswp?.destroy())

function close() {
    pswp?.close()
}

defineExpose({close})
</script>

<template>
    <span class="hidden" />
</template>
