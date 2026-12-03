/**
 * md-editor-v3 的全局配置（编辑器、预览共用，模块加载时执行一次）
 * - 高亮、KaTeX、Mermaid 用本地打包的实例，不从 CDN 加载（离线、Electron 照常可用）；prettier、裁剪、ECharts 不用
 * - 高亮配色走主题 token（见 markdown.css），KaTeX 样式在这里引入
 * - 界面语言：中文（简繁）用 zh-CN，其余 en-US
 * - 预览里的图片由组件自己处理点击（打开图片查看器），不用 md-editor 的放大
 */
import {computed} from 'vue'
import hljs from 'highlight.js/lib/common'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import {config} from 'md-editor-v3'
import 'md-editor-v3/lib/style.css'
import mermaid from 'mermaid'
import {previewImage} from '@/dialog/message-file'
import {languageName} from '@/i18n'
import {themeName} from '@/system/theme'
import './markdown.css'

config({
    editorExtensions: {
        highlight: {instance: hljs},
        katex: {instance: katex},
        mermaid: {instance: mermaid},
    },
})

export const mdLanguage = languageName === 'zh' || languageName === 'zh-CHT' ? 'zh-CN' : 'en-US'

export const mdTheme = computed(() => themeName.value)

/** 预览里点了图片时打开图片查看器（带上预览里所有图片） */
export function previewClickedImage(event: MouseEvent, root: HTMLElement | null | undefined): void {
    const target = event.target as Element
    if (!(target instanceof HTMLImageElement) || !target.src || !root) {
        return
    }
    const list = [...root.querySelectorAll<HTMLImageElement>('.md-editor-preview img')].flatMap(img => img.src ? [{src: img.src, width: -1, height: -1}] : [])
    previewImage(target.src, list)
}
