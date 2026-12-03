<script setup lang="ts">
/**
 * 富文本编辑器（Tiptap，文件"文本"、工作汇报用；输出与旧版 TinyMCE 相同的 HTML，见 extensions.ts）；高度占满父元素，内容区自己滚动
 * - 顶部工具栏（RichToolbar，桌面完整、触屏精简）；查找替换条在工具栏下方，Ctrl / ⌘ + F 也能打开
 * - 全屏：同一个编辑器挪进全屏弹窗，右上角「完成」（或 Esc / 返回）收起
 * - 预览：弹窗里按只读样式显示当前内容，点图片看大图
 * - 粘贴 / 拖入文件：图片按图片上传（2048×2048 等比缩小），其余按文件上传插入链接；上传中显示"正在上传文件..."
 * - 只读：没有工具栏，点图片打开图片查看器（带上内容里所有图片），点链接打开
 * - 右键菜单（桌面编辑时）：清单、格式、颜色、链接、图片、预览图片、全屏
 * - Ctrl / ⌘ + S emit save；外部改了 v-model 且与编辑器内容不同时替换编辑器内容
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {Editor} from '@tiptap/core'
import {Check, Maximize2} from 'lucide-vue-next'
import {openExternal} from '@/app/open'
import {$L} from '@/i18n'
import type {DropdownOption} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {useTouch} from '@/ui/viewport'
import ImageBrowser from '@/upload/ImageBrowser.vue'
import {sameContent} from '../content'
import {type EditorCommand, useEditorTools} from '../tools'
import {IMAGE_MAX_COUNT} from '../upload'
import {richEditorExtensions} from './extensions'
import FindBar from './FindBar.vue'
import RichToolbar, {type ToolbarAction} from './RichToolbar.vue'
import '../content.css'

const {readonly = false, placeholder = ''} = defineProps<{
    readonly?: boolean
    placeholder?: string
}>()

const content = defineModel<string>({default: ''})

const emit = defineEmits<{
    /** Ctrl / ⌘ + S */
    save: []
}>()

const touch = useTouch()
const host = useTemplateRef<HTMLElement>('host')
const fullHost = useTemplateRef<HTMLElement>('fullHost')
const fullscreen = ref(false)
const finding = ref(false)
const previewOpen = ref(false)
const previewHtml = ref('')
/** 让工具栏的激活状态、查找结果跟着编辑器刷新 */
const version = ref(0)

const editor: Editor = new Editor({
    content: content.value,
    editable: !readonly,
    extensions: richEditorExtensions(placeholder),
    editorProps: {
        attributes: {class: 'rich-content'},
        handlePaste(_view, event) {
            if (event.clipboardData?.getData('text/html')) {
                return false
            }
            return tools.insertFiles(event.clipboardData?.files)
        },
        handleDrop(view, event) {
            const pos = view.posAtCoords({left: event.clientX, top: event.clientY})?.pos
            return tools.insertFiles(event.dataTransfer?.files, pos)
        },
        handleClick(view, _pos, event) {
            const target = event.target as Element
            const link = target.closest?.('a[href]')?.getAttribute('href')
            if (link && (!view.editable || event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                openExternal(link)
                return true
            }
            if (!view.editable && target.tagName === 'IMG') {
                tools.preview(target.getAttribute('src') ?? undefined)
                return true
            }
            return false
        },
        handleKeyDown(_view, event) {
            if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
                return false
            }
            const key = event.key.toLowerCase()
            if (key === 's') {
                event.preventDefault()
                emit('save')
                return true
            }
            if (key === 'f' && editor.isEditable) {
                event.preventDefault()
                finding.value = true
                return true
            }
            return false
        },
    },
    onUpdate: () => {
        content.value = editor.getHTML()
    },
    onTransaction: () => version.value++,
})

const tools = useEditorTools(() => editor)

watch(content, value => {
    if (!sameContent(value, editor.getHTML())) {
        editor.commands.setContent(value || '', {emitUpdate: false})
    }
})

watch(() => readonly, value => {
    editor.setEditable(!value, false)
    if (value) {
        fullscreen.value = false
        finding.value = false
    }
})

onMounted(() => host.value?.appendChild(editor.view.dom))
onBeforeUnmount(() => editor.destroy())

/* ---------- 全屏、预览 ---------- */

watch(fullscreen, value => void nextTick(() => {
    const target = value ? fullHost.value : host.value
    target?.appendChild(editor.view.dom)
    if (value) {
        editor.commands.focus()
    }
}))

function onAction(action: ToolbarAction) {
    switch (action) {
        case 'find':
            finding.value = !finding.value
            break
        case 'preview':
            previewHtml.value = editor.getHTML()
            previewOpen.value = true
            break
        case 'fullscreen':
            fullscreen.value = true
            break
    }
}

function onPreviewClick(event: MouseEvent) {
    const target = event.target as Element
    if (target.tagName === 'IMG') {
        tools.preview(target.getAttribute('src') ?? undefined)
    }
}

/* ---------- 右键菜单 ---------- */

function onContextMenu(event: MouseEvent) {
    if (touch.value || readonly) {
        return
    }
    event.preventDefault()
    // 右键图片时选中它（菜单里的「预览图片」据此判断）
    const pos = editor.view.posAtCoords({left: event.clientX, top: event.clientY})
    if ((event.target as Element).tagName === 'IMG' && pos) {
        editor.commands.setNodeSelection(pos.inside > -1 ? pos.inside : pos.pos)
    }
    const extra: DropdownOption[] = fullscreen.value ? [] : [{label: $L('全屏'), icon: Maximize2, command: 'full', divided: true}]
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items: tools.menuItems(extra),
        onSelect: ({command}) => {
            if (command === 'full') {
                fullscreen.value = true
            } else {
                tools.run(command as EditorCommand)
            }
        },
    })
}

const uploading = computed(() => tools.uploading.value > 0)

defineExpose({focus: () => editor.commands.focus()})
</script>

<template>
    <div class="relative flex h-full min-h-0 flex-col">
        <template v-if="!readonly && !fullscreen">
            <RichToolbar class="shrink-0 border-b border-separator" :editor :tools :version :compact="touch" @action="onAction" />
            <FindBar v-if="finding" class="shrink-0" :editor :version @close="finding = false" />
        </template>
        <div class="min-h-0 flex-1 overflow-auto px-4 py-3" @contextmenu="onContextMenu">
            <div ref="host" class="h-full [&>.rich-content]:min-h-full" />
        </div>
        <div v-if="uploading && !fullscreen" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2">
            <DooSpin />{{ $L('正在上传文件...') }}
        </div>
        <DooModal v-model:open="fullscreen" fullscreen bare>
            <div class="flex shrink-0 items-center border-b border-separator">
                <RichToolbar class="flex-1" :editor :tools :version :compact="touch" fullscreen @action="onAction" />
                <DooButton class="mr-2 shrink-0" type="primary" size="small" :icon="Check" @click="fullscreen = false">{{ $L('完成') }}</DooButton>
            </div>
            <FindBar v-if="finding" class="shrink-0" :editor :version @close="finding = false" />
            <div class="relative min-h-0 flex-1 overflow-auto px-4 pt-2 pb-[calc(var(--safe-bottom)+16px)]" @contextmenu="onContextMenu">
                <div ref="fullHost" class="mx-auto min-h-full max-w-[900px] [&>.rich-content]:min-h-[60vh]" />
                <div v-if="uploading" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2">
                    <DooSpin />{{ $L('正在上传文件...') }}
                </div>
            </div>
        </DooModal>
        <DooModal v-model:open="previewOpen" :title="$L('预览')" :width="900">
            <!-- eslint-disable-next-line vue/no-v-html -- 编辑器按 schema 输出的内容 -->
            <div class="rich-content" @click="onPreviewClick" v-html="previewHtml" />
        </DooModal>
        <ImageBrowser v-model:open="tools.browseOpen.value" v-model="tools.browsed.value" :max="IMAGE_MAX_COUNT" />
    </div>
</template>
