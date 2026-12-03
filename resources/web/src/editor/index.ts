/**
 * 编辑器入口：富文本、Markdown 编辑器与 Markdown 预览按需加载（Tiptap 表格、md-editor、Mermaid、KaTeX 体积大，用到才下载）
 * 加载中显示"加载组件中..."
 */
import {defineAsyncComponent, h, type Component} from 'vue'
import DooSpin from '@/ui/DooSpin.vue'
import {$L} from '@/i18n'

function lazy<T extends Component>(loader: () => Promise<{default: T}>): T {
    return defineAsyncComponent({
        loader,
        loadingComponent: () => h(DooSpin, {fix: true}, () => $L('加载组件中...')),
        delay: 200,
    }) as T
}

export const RichEditor = lazy(() => import('./rich/RichEditor.vue'))
export const MarkdownEditor = lazy(() => import('./markdown/MarkdownEditor.vue'))
export const MarkdownPreview = lazy(() => import('./markdown/MarkdownPreview.vue'))
