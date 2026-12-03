<script setup lang="ts">
/**
 * 更新日志（设置子页 version）：最近 50 条，Markdown 渲染
 */
import {onMounted, ref} from 'vue'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'

const loading = ref(true)
const log = ref('')

onMounted(async () => {
    try {
        const {data} = await get<{updateLog?: string}>('system/get/updatelog', {take: 50})
        log.value = data.updateLog ?? ''
    } catch (error) {
        toastApiError(error)
    } finally {
        loading.value = false
    }
})

// 标题与列表间距沿用旧版更新日志的排版
const LOG_CLASS = [
    'bg-transparent! [&_h1,&_h2,&_h3,&_h4,&_h5,&_h6]:leading-[1.25]',
    '[&_h2]:mt-[1.5em]! [&_h2]:mb-[1em]! [&_h2]:pb-[.4em]! [&_h2]:text-[1.5em]!',
    '[&_h3]:mt-[1.5em]! [&_h3]:mb-[1em]! [&_h3]:text-[1.2em]!',
    '[&_ol,&_ul]:pl-[2em]! [&_ol,&_ul]:leading-normal! [&_li]:mt-[.25em]!',
]
</script>

<template>
    <div class="px-[34px] py-6">
        <div v-if="loading" class="text-[16px] text-text">{{ $L('加载中...') }}</div>
        <MarkdownView v-else :class="LOG_CLASS" :text="log" />
    </div>
</template>
