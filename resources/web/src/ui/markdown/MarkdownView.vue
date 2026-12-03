<script setup lang="ts">
/**
 * 显示 Markdown（渲染见 render.ts）
 * - 代码块右上角"复制"复制代码
 * - dootask:// 链接站内打开；AI 建议按钮（ai-apply / ai-dismiss）交给任务模块的 task.aiSuggestion 命令
 * - 其他链接新窗口打开（由全局链接规则分流）
 * - plain：不带 Markdown 排版，文字样式跟随外层（项目描述）
 */
import {computed} from 'vue'
import {copyText} from '@/app/copy'
import {openDootaskLink, type DootaskLinkType} from '@/app/dootask-link'
import {runCommand} from '@/shell/commands'
import {renderMarkdown} from './render'
import 'katex/dist/katex.min.css'
import './markdown.css'

const {text, plain, beforeNavigate} = defineProps<{
    text: string
    plain?: boolean
    /** 站内跳转前调用（如关掉所在弹窗） */
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const html = computed(() => renderMarkdown(text))

function onClick(event: MouseEvent) {
    const target = event.target as HTMLElement
    if (target.classList.contains('code-block-copy')) {
        const code = target.closest('.code-block')?.querySelector('.code-block-body')
        void copyText(code?.textContent ?? '')
        return
    }
    const href = target.closest('a')?.getAttribute('href') ?? ''
    if (!href.startsWith('dootask://')) {
        return
    }
    event.preventDefault()
    event.stopPropagation()
    if (/^dootask:\/\/ai-(apply|dismiss)\//.test(href)) {
        runCommand('task.aiSuggestion', href)
    } else {
        openDootaskLink(href, {beforeNavigate})
    }
}
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -- 服务端消息内容 -->
    <div :class="{'markdown-body': !plain}" @click="onClick" v-html="html" />
</template>
