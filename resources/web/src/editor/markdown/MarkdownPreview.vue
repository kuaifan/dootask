<script setup lang="ts">
/**
 * Markdown 只读预览（md-editor-v3 的 MdPreview，样式同编辑器的预览）：点图片打开图片查看器（带上内容里所有图片）
 */
import {useTemplateRef} from 'vue'
import {MdPreview} from 'md-editor-v3'
import {mdLanguage, mdTheme, previewClickedImage} from './setup'

const {content} = defineProps<{
    content: string
}>()

const root = useTemplateRef<HTMLElement>('root')
</script>

<template>
    <div ref="root" @click="previewClickedImage($event, root)">
        <MdPreview
            :model-value="content"
            :theme="mdTheme"
            :language="mdLanguage"
            preview-theme="vuepress"
            no-echarts
            no-img-zoom-in
        />
    </div>
</template>
