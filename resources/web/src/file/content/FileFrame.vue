<script setup lang="ts">
/**
 * 文件内容用的 iframe（在线预览、图表、思维导图）：铺满父元素
 * - 只收这个 iframe 发来的消息（字符串按 JSON 解析），emit message
 * - 在线预览里点图片（source: fileView、action: picture）直接打开图片查看器
 * - post(message)：给 iframe 发消息
 */
import {useTemplateRef} from 'vue'
import {useEventListener} from '@vueuse/core'
import {runCommand} from '@/shell/commands'

defineProps<{
    src: string
}>()

const emit = defineEmits<{
    load: []
    message: [data: Record<string, unknown>]
}>()

const frame = useTemplateRef<HTMLIFrameElement>('frame')

function parse(data: unknown): Record<string, unknown> | null {
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data)
        } catch {
            return null
        }
    }
    return data && typeof data === 'object' ? data as Record<string, unknown> : null
}

useEventListener(window, 'message', ({data, source}: MessageEvent) => {
    if (!source || source !== frame.value?.contentWindow) {
        return
    }
    const message = parse(data)
    if (!message) {
        return
    }
    if (message['source'] === 'fileView' && message['action'] === 'picture') {
        const {index, array} = message['params'] as {index: number, array: string[]}
        runCommand('media.preview', {index, list: array.map(src => ({src, width: 0, height: 0}))})
    }
    emit('message', message)
})

function post(message: unknown) {
    frame.value?.contentWindow?.postMessage(message, '*')
}

defineExpose({post})
</script>

<template>
    <iframe ref="frame" class="absolute inset-0 size-full border-0" :src @load="emit('load')" />
</template>
