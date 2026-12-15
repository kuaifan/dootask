<script setup lang="ts">
/**
 * 任务详细描述（Tiptap，输出与旧版相同的 HTML，见 extensions.ts）
 * - 鼠标设备：行内直接编辑，失去焦点时 emit save；右键弹出格式菜单（清单、加粗 / 斜体 / 下划线、颜色、链接、图片、历史记录、全屏）
 *   点清单勾选框立即 emit save；按住 Ctrl / ⌘ 点链接打开
 * - 触屏：行内只读，点一下弹出操作菜单（标记已选 / 未选、打开链接、查看图片、编辑描述、历史记录），编辑在全屏里进行
 *   标记已选 / 未选 emit save(true)（直接保存）；其余 emit save(false)，使用方在触屏上先问一下再保存（同旧版）
 * - 全屏编辑：同一个编辑器挪进全屏弹窗，顶部工具栏，「完成」（或 Esc / 返回）收起并 emit save
 * - 粘贴 / 拖入图片文件：以 base64 插入（后端保存时转存为图片，同旧版）
 * - 外部改了 v-model（推送、重新加载）且与编辑器内容不同时，替换编辑器内容
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {Editor} from '@tiptap/core'
import {Bold, Check, ChevronDown, History, Image as ImageIcon, Italic, List, ListChecks, ListOrdered, Maximize2, PaintBucket, Palette, Underline} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {openExternal} from '@/app/open'
import type {DropdownOption} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {useTouch} from '@/ui/viewport'
import ImageBrowser from '@/upload/ImageBrowser.vue'
import {clipboardFiles, preferHtmlPaste} from '@/utils/upload'
import {sameContent} from '@/editor/content'
import {taskEditorExtensions} from './extensions'
import {type EditorCommand, useEditorTools} from '@/editor/tools'
import {IMAGE_MAX_COUNT} from '@/editor/upload'
import '@/editor/content.css'

const {placeholder = '', placeholderFull = '', readonly = false, history = false} = defineProps<{
    placeholder?: string
    /** 全屏编辑时的占位文字（不填同 placeholder） */
    placeholderFull?: string
    readonly?: boolean
    /** 菜单里有「历史记录」 */
    history?: boolean
}>()

const content = defineModel<string>({default: ''})

const emit = defineEmits<{
    /** 内容可能改了（失去焦点、勾选清单、全屏收起），由使用方比对后保存；force 为勾选清单 */
    save: [force: boolean]
    history: []
}>()

const touch = useTouch()
const host = useTemplateRef<HTMLElement>('host')
const fullHost = useTemplateRef<HTMLElement>('fullHost')
const fullscreen = ref(false)
/** 让工具栏的激活状态跟着光标刷新 */
const version = ref(0)

const editable = computed(() => !readonly && (fullscreen.value || !touch.value))

function readImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
    })
}

/** 粘贴 / 拖入的图片文件以 base64 插入；没有图片文件时交给默认处理 */
function insertImageFiles(files: FileList | File[] | undefined, pos?: number): boolean {
    const images = [...files ?? []].filter(file => file.type.startsWith('image/'))
    if (images.length === 0) {
        return false
    }
    void Promise.all(images.map(readImage)).then(sources => {
        const nodes = sources.map(src => ({type: 'image', attrs: {src}}))
        const chain = editor.chain().focus()
        ;(pos === undefined ? chain : chain.setTextSelection(pos)).insertContent(nodes).run()
    })
    return true
}

const editor: Editor = new Editor({
    content: content.value,
    editable: editable.value,
    extensions: taskEditorExtensions({
        placeholder: () => readonly ? '' : fullscreen.value ? placeholderFull || placeholder : placeholder,
        onReadOnlyChecked: () => false,
    }),
    editorProps: {
        attributes: {class: 'rich-content'},
        handlePaste(_view, event) {
            const files = clipboardFiles(event.clipboardData)
            if (preferHtmlPaste(event.clipboardData, files)) {
                return false
            }
            return insertImageFiles(files)
        },
        handleDrop(view, event) {
            const pos = view.posAtCoords({left: event.clientX, top: event.clientY})?.pos
            return insertImageFiles(event.dataTransfer?.files, pos)
        },
        handleClick(_view, _pos, event) {
            const link = (event.target as Element).closest?.('a[href]')
            if (link && (event.metaKey || event.ctrlKey)) {
                openExternal(link.getAttribute('href')!)
                return true
            }
            return false
        },
    },
    onUpdate: () => {
        content.value = editor.getHTML()
    },
    onBlur: () => {
        if (!fullscreen.value) {
            emit('save', false)
        }
    },
    onTransaction: () => version.value++,
})

const tools = useEditorTools(() => editor)

watch(content, value => {
    if (!sameContent(value, editor.getHTML())) {
        editor.commands.setContent(value || '', {emitUpdate: false})
    }
})

watch(editable, value => editor.setEditable(value, false))

onMounted(() => host.value?.appendChild(editor.view.dom))
// 挂在编辑器自身上：全屏时它会被移进弹窗，跟着走
editor.view.dom.addEventListener('mousedown', onCheckboxMouseDown, true)
editor.view.dom.addEventListener('click', onCheckboxClick, true)
onBeforeUnmount(() => editor.destroy())

/* ---------- 全屏 ---------- */

function openFull() {
    if (!readonly) {
        fullscreen.value = true
    }
}

watch(fullscreen, value => void nextTick(() => {
    const target = value ? fullHost.value : host.value
    target?.appendChild(editor.view.dom)
    // 重新算占位文字
    editor.view.dispatch(editor.state.tr)
    if (value) {
        editor.commands.focus('end')
    } else {
        emit('save', false)
    }
}))

/* ---------- 鼠标：右键菜单 ---------- */

function extraItems(): DropdownOption[] {
    return [
        ...history ? [{label: $L('历史记录'), icon: History, command: 'history', divided: true}] : [],
        {label: $L('全屏'), icon: Maximize2, command: 'full', divided: !history},
    ]
}

function runCommand(command: string) {
    if (command === 'history') {
        emit('history')
    } else if (command === 'full') {
        openFull()
    } else {
        tools.run(command as EditorCommand)
    }
}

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
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items: tools.menuItems(extraItems()),
        onSelect: item => runCommand(String(item.command)),
    })
}

// 鼠标点清单勾选框：按下时直接改文档，不靠浏览器原生的点击切换（有的 Chrome 环境里原生切换不生效，点了没反应）
// 在外层捕获阶段处理：Tiptap 在勾选框上拦了 mousedown，ProseMirror 自己的事件处理收不到
function onCheckboxMouseDown(event: MouseEvent) {
    const item = checkboxItem(event)
    // Ctrl + 点击在 macOS 上是右键，交给右键菜单
    if (item && event.button === 0 && !event.ctrlKey && editor.isEditable) {
        event.preventDefault()
        toggleChecked(item)
    }
}

// 按下时已经切换过，鼠标点击不再让原生切换一次（键盘、脚本触发的点击 detail 为 0，照常走 change）
function onCheckboxClick(event: MouseEvent) {
    if (checkboxItem(event) && event.detail > 0 && editor.isEditable) {
        event.preventDefault()
    }
}

/** 清单勾选框变化（键盘、脚本触发的点击；Tiptap 已改好文档）：立即保存 */
function onChange(event: Event) {
    if ((event.target as HTMLInputElement).type === 'checkbox' && editor.isEditable && !fullscreen.value) {
        emit('save', true)
    }
}

/* ---------- 触屏：点按菜单 ---------- */

/** 事件落在清单勾选框上时返回所在的清单项 */
function checkboxItem(event: Event): HTMLElement | null {
    const target = event.target as HTMLElement
    return target instanceof HTMLInputElement && target.type === 'checkbox' ? target.closest<HTMLElement>('ul.tox-checklist > li') : null
}

function toggleChecked(item: HTMLElement) {
    // 从正文那一格定位（第一个子元素是勾选框，不在文档里）
    const pos = editor.view.posAtDOM(item.querySelector(':scope > div') ?? item, 0)
    const $pos = editor.state.doc.resolve(pos)
    for (let depth = $pos.depth; depth > 0; depth--) {
        const node = $pos.node(depth)
        if (node.type.name === 'taskItem') {
            editor.view.dispatch(editor.state.tr.setNodeMarkup($pos.before(depth), undefined, {...node.attrs, checked: !node.attrs['checked']}))
            if (!fullscreen.value) {
                emit('save', true)
            }
            return
        }
    }
}

function onTap(event: MouseEvent) {
    if (!touch.value || fullscreen.value) {
        return
    }
    event.preventDefault()
    event.stopPropagation()
    const target = event.target as HTMLElement
    const item = target.closest<HTMLElement>('ul.tox-checklist > li')
    const link = target.closest('a[href]')?.getAttribute('href')
    const image = target.tagName === 'IMG' ? target.getAttribute('src') : null
    const items: DropdownOption[] = []
    if (item && !readonly) {
        items.push({label: item.classList.contains('tox-checklist--checked') ? $L('标记未选') : $L('标记已选'), command: 'check'})
    }
    if (link) {
        items.push({label: $L('打开链接'), command: 'link'})
    }
    if (image) {
        items.push({label: $L('查看图片'), command: 'image'})
    }
    if (!readonly) {
        items.push({label: $L('编辑描述'), command: 'edit'})
    }
    if (history) {
        items.push({label: $L('历史记录'), command: 'history'})
    }
    if (items.length === 0) {
        return
    }
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items,
        onSelect: ({command}) => {
            switch (command) {
                case 'check':
                    toggleChecked(item!)
                    break
                case 'link':
                    openExternal(link!)
                    break
                case 'image':
                    tools.preview(image!)
                    break
                case 'edit':
                    openFull()
                    break
                case 'history':
                    emit('history')
                    break
            }
        },
    })
}

/* ---------- 全屏工具栏 ---------- */

interface Tool {
    name: string
    label: string
    icon: typeof Bold
    command?: EditorCommand
    active?: () => boolean
    children?: DropdownOption[]
}

const blockItems = computed<DropdownOption[]>(() => {
    void version.value
    return [
        {label: $L('正文'), command: 'paragraph', checked: editor.isActive('paragraph')},
        ...[1, 2, 3, 4, 5, 6].map(level => ({label: $L('标题(*)', level), command: `heading:${level}`, checked: editor.isActive('heading', {level})})),
    ]
})

const blockLabel = computed(() => blockItems.value.find(item => item.checked)?.label ?? $L('正文'))

function setBlock(command: string) {
    const chain = editor.chain().focus()
    if (command === 'paragraph') {
        chain.setParagraph().run()
    } else {
        chain.setHeading({level: Number(command.split(':')[1]) as 1 | 2 | 3 | 4 | 5 | 6}).run()
    }
}

const toolGroups = computed<Tool[][]>(() => {
    return [
        [{name: 'image', label: $L('图片'), icon: ImageIcon, children: tools.imageItems()}],
        [
            {name: 'checklist', label: $L('清单'), icon: ListChecks, command: 'checklist', active: () => editor.isActive('taskList')},
            {name: 'bullet', label: $L('无序列表'), icon: List, active: () => editor.isActive('bulletList')},
            {name: 'ordered', label: $L('有序列表'), icon: ListOrdered, active: () => editor.isActive('orderedList')},
        ],
        [
            {name: 'bold', label: $L('加粗'), icon: Bold, command: 'bold', active: () => editor.isActive('bold')},
            {name: 'italic', label: $L('斜体'), icon: Italic, command: 'italic', active: () => editor.isActive('italic')},
            {name: 'underline', label: $L('下划线'), icon: Underline, command: 'underline', active: () => editor.isActive('underline')},
            {name: 'color', label: $L('文字颜色'), icon: Palette, children: tools.colorItems('color')},
            {name: 'background', label: $L('背景颜色'), icon: PaintBucket, children: tools.colorItems('background')},
        ],
    ]
})

function isActive(tool: Tool): boolean {
    void version.value
    return tool.active?.() ?? false
}

function runTool(tool: Tool) {
    if (tool.name === 'bullet') {
        editor.chain().focus().toggleBulletList().run()
    } else if (tool.name === 'ordered') {
        editor.chain().focus().toggleOrderedList().run()
    } else if (tool.command) {
        tools.run(tool.command)
    }
}

function onFullContextMenu(event: MouseEvent) {
    event.preventDefault()
    const pos = editor.view.posAtCoords({left: event.clientX, top: event.clientY})
    if ((event.target as Element).tagName === 'IMG' && pos) {
        editor.commands.setNodeSelection(pos.inside > -1 ? pos.inside : pos.pos)
    }
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items: tools.menuItems(),
        onSelect: item => tools.run(item.command as EditorCommand),
    })
}

defineExpose({openFull, focus: () => editor.commands.focus()})
</script>

<template>
    <div class="relative min-h-6" @click.capture="onTap" @contextmenu="onContextMenu" @change="onChange">
        <div ref="host" />
        <div v-if="tools.uploading.value > 0 && !fullscreen" class="absolute inset-0 flex items-center justify-center bg-surface/60">
            <DooSpin />
        </div>
        <DooModal v-model:open="fullscreen" fullscreen bare>
            <div class="flex shrink-0 items-center border-b border-separator">
                <div class="flex min-w-0 flex-1 items-center overflow-x-auto px-2 py-1.5 [scrollbar-width:none]" @mousedown.prevent>
                    <template v-for="(group, index) in toolGroups" :key="index">
                        <span v-if="index > 0" class="mx-1 h-4 w-px shrink-0 bg-separator" />
                        <template v-for="tool in group" :key="tool.name">
                            <DooDropdown v-if="tool.children" :items="tool.children" @command="command => tools.run(command as EditorCommand)">
                                <button v-tooltip="tool.label" type="button" class="flex h-8 shrink-0 items-center gap-0.5 rounded px-1.5 text-text-2 hover:bg-fill-hover">
                                    <DooIcon :icon="tool.icon" class="text-[16px]" /><DooIcon :icon="ChevronDown" class="text-[12px] text-text-3" />
                                </button>
                            </DooDropdown>
                            <button
                                v-else
                                v-tooltip="tool.label"
                                type="button"
                                class="flex size-8 shrink-0 items-center justify-center rounded text-[16px]"
                                :class="isActive(tool) ? 'bg-primary-soft text-primary-text' : 'text-text-2 hover:bg-fill-hover'"
                                @click="runTool(tool)"
                            >
                                <DooIcon :icon="tool.icon" />
                            </button>
                        </template>
                        <DooDropdown v-if="index === 1" :items="blockItems" @command="command => setBlock(String(command))">
                            <button type="button" class="flex h-8 shrink-0 items-center gap-0.5 rounded px-2 text-[13px] text-text-2 hover:bg-fill-hover">
                                {{ blockLabel }}<DooIcon :icon="ChevronDown" class="text-[12px] text-text-3" />
                            </button>
                        </DooDropdown>
                    </template>
                </div>
                <DooButton class="mr-2 shrink-0" type="primary" size="small" :icon="Check" @click="fullscreen = false">{{ $L('完成') }}</DooButton>
            </div>
            <div class="relative min-h-0 flex-1 overflow-auto px-4 pt-2 pb-[calc(var(--safe-bottom)+16px)]" @contextmenu="onFullContextMenu">
                <div ref="fullHost" class="mx-auto max-w-[900px] [&>.rich-content]:min-h-[60vh]" />
                <div v-if="tools.uploading.value > 0" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2">
                    <DooSpin />{{ $L('正在上传文件...') }}
                </div>
            </div>
        </DooModal>
        <ImageBrowser v-model:open="tools.browseOpen.value" v-model="tools.browsed.value" :max="IMAGE_MAX_COUNT" />
    </div>
</template>
