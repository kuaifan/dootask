<script setup lang="ts">
/**
 * Markdown 编辑器（md-editor-v3，文件 Markdown 用）；高度占满父元素
 * - 工具栏同旧版：撤销重做 | 标题 加粗 斜体 删除线 引用 | 列表 清单 表格 | 链接 图片 代码 公式 图表 || 预览 目录 全屏
 * - 图片按钮弹菜单：上传图片、浏览图片空间、上传本地文件（插入"名称 (大小)"链接）
 * - 粘贴 / 拖入文件：图片插入 ![名称](地址)，其余插入文件链接；上传中显示"正在上传文件..."
 * - 预览里点图片打开图片查看器（带上预览里所有图片）
 * - 窗口宽于 1200 时默认打开目录（占一栏，不盖住预览）；窄屏默认不分栏预览
 * - 页面全屏进浮层栈：层级跟其它浮层统一，返回手势（安卓返回键等）退出全屏
 * - Ctrl / ⌘ + S emit save
 */
import {onMounted, ref, useTemplateRef, watch} from 'vue'
import {useWindowSize} from '@vueuse/core'
import {Image as ImageIcon} from 'lucide-vue-next'
import {type ExposeParam, MdEditor, NormalToolbar, type ToolbarNames} from 'md-editor-v3'
import {$L} from '@/i18n'
import {useLayer} from '@/ui/layer/stack'
import {openMenu} from '@/ui/menu'
import {useNarrow} from '@/ui/viewport'
import ImageBrowser from '@/upload/ImageBrowser.vue'
import type {ImageValue} from '@/upload/image'
import {chooseFiles} from '@/utils/upload'
import {attachmentTitle} from '../attachment'
import {IMAGE_MAX_COUNT, useEditorUpload} from '../upload'
import {mdLanguage, mdTheme, previewClickedImage} from './setup'

const {placeholder = ''} = defineProps<{
    placeholder?: string
}>()

const content = defineModel<string>({default: ''})

const emit = defineEmits<{
    /** Ctrl / ⌘ + S */
    save: []
}>()

const TOOLBARS: ToolbarNames[] = [
    'revoke', 'next', '-',
    'title', 'bold', 'italic', 'strikeThrough', 'quote', '-',
    'unorderedList', 'orderedList', 'task', 'table', '-',
    'link', 0, 'code', 'codeRow', 'katex', 'mermaid',
    '=', 'preview', 'catalog', 'pageFullscreen',
]

const root = useTemplateRef<HTMLElement>('root')
const editor = useTemplateRef<ExposeParam>('editor')
const narrow = useNarrow()
const {width} = useWindowSize()
const browseOpen = ref(false)
const browsed = ref<ImageValue[]>([])
const pageFullscreen = ref(false)
const {zIndex} = useLayer(pageFullscreen, () => ({onBack: () => editor.value?.togglePageFullscreen(false)}))

/** 在光标处插入（替换选中的文字） */
function insert(text: string) {
    editor.value?.insert(() => ({targetValue: text}))
}

const upload = useEditorUpload<never>({
    image: (url, file) => insert(`![${file.name}](${url})\n`),
    file: data => insert(`[${attachmentTitle(data)}](${data.url})`),
})

watch(browseOpen, open => {
    if (!open && browsed.value.length > 0) {
        insert(browsed.value.map(item => `![image](${item.url})\n`).join(''))
        browsed.value = []
    }
})

function openImageMenu(event: MouseEvent) {
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('上传图片'), command: 'upload'},
            {label: $L('浏览图片空间'), command: 'browse'},
            {label: $L('上传本地文件'), command: 'file'},
        ],
        onSelect: ({command}) => {
            if (command === 'upload') {
                void chooseFiles({multiple: true, accept: 'image/*'}).then(files => upload.uploadImages(files))
            } else if (command === 'browse') {
                browseOpen.value = true
            } else {
                void chooseFiles({multiple: true}).then(files => upload.uploadFiles(files))
            }
        },
    })
}

/** 粘贴 / 拖入的文件在 md-editor 之前接住（它自己只收图片、其余文件丢掉） */
function onTransfer(event: ClipboardEvent | DragEvent) {
    const files = event instanceof DragEvent ? event.dataTransfer?.files : event.clipboardData?.files
    if (upload.insertFiles(files)) {
        event.preventDefault()
        event.stopPropagation()
    }
}

onMounted(() => {
    editor.value?.on('pageFullscreen', status => pageFullscreen.value = status)
    if (width.value > 1200) {
        editor.value?.toggleCatalog(true)
    }
})

defineExpose({focus: () => editor.value?.focus()})
</script>

<template>
    <div ref="root" class="relative h-full min-h-0" @click="previewClickedImage($event, root)" @paste.capture="onTransfer" @drop.capture="onTransfer">
        <MdEditor
            ref="editor"
            v-model="content"
            class="h-full!"
            :style="{'--md-fullscreen-z': zIndex}"
            :theme="mdTheme"
            :language="mdLanguage"
            :placeholder
            :toolbars="TOOLBARS"
            :preview="!narrow"
            preview-theme="vuepress"
            catalog-layout="flat"
            no-prettier
            no-upload-img
            no-echarts
            no-img-zoom-in
            @save="emit('save')"
        >
            <template #defToolbars>
                <NormalToolbar :title="$L('图片')" @click="openImageMenu">
                    <DooIcon class="md-editor-icon" :icon="ImageIcon" />
                </NormalToolbar>
            </template>
        </MdEditor>
        <div
            v-if="upload.uploading.value > 0"
            :class="pageFullscreen ? 'fixed' : 'absolute'"
            :style="{zIndex: pageFullscreen ? zIndex + 1 : 10}"
            class="inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2"
        >
            <DooSpin />{{ $L('正在上传文件...') }}
        </div>
        <ImageBrowser v-model:open="browseOpen" v-model="browsed" :max="IMAGE_MAX_COUNT" />
    </div>
</template>
