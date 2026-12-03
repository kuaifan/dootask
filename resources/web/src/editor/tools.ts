/**
 * 富文本编辑器的公共操作（任务描述、文件"文本"等的右键菜单与工具栏共用）：清单、加粗 / 斜体 / 下划线、文字颜色 / 背景色、链接、
 * 上传图片 / 图片空间、上传文件、预览图片
 * - 上传图片 / 文件、粘贴拖入的文件见 upload.ts（传 pos 插到落点）
 * - 图片空间：可多选，关闭时把选中的插进光标处
 */
import {ref, watch} from 'vue'
import type {Editor} from '@tiptap/core'
import {Bold, Image, Italic, Link, ListChecks, Palette, PaintBucket, Underline} from 'lucide-vue-next'
import {previewImage} from '@/dialog/message-file'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import type {ImageValue} from '@/upload/image'
import {chooseFiles} from '@/utils/upload'
import {attachmentTitle} from './attachment'
import {contentImages} from './content'
import type {TextColorKind} from './schema'
import {useEditorUpload} from './upload'

/** 同旧版（TinyMCE）调色板的常用色 */
/* eslint-disable local/no-hardcoded-color -- 文字颜色写进任务描述内容，是业务数据，与主题无关 */
const COLORS: ReadonlyArray<{name: string, color: string}> = [
    {name: '红色', color: '#e03e2d'},
    {name: '橙色', color: '#e67e23'},
    {name: '黄色', color: '#f1c40f'},
    {name: '绿色', color: '#2dc26b'},
    {name: '青色', color: '#169179'},
    {name: '蓝色', color: '#3598db'},
    {name: '紫色', color: '#b96ad9'},
    {name: '灰色', color: '#95a5a6'},
    {name: '黑色', color: '#000000'},
]
/* eslint-enable local/no-hardcoded-color */

export type EditorCommand = 'checklist' | 'bold' | 'italic' | 'underline' | 'link' | 'upload' | 'browse' | 'file' | 'preview'
    | `color:${string}` | `background:${string}`

export function useEditorTools(getEditor: () => Editor | undefined) {
    const browseOpen = ref(false)
    const browsed = ref<ImageValue[]>([])

    function insertImages(urls: string[], pos?: number) {
        const chain = getEditor()?.chain().focus()
        ;(pos === undefined ? chain : chain?.setTextSelection(pos))?.insertContent(urls.map(src => ({type: 'image', attrs: {src}}))).run()
    }

    watch(browseOpen, open => {
        if (!open && browsed.value.length > 0) {
            insertImages(browsed.value.map(item => item.url))
            browsed.value = []
        }
    })

    const {uploading, uploadImages, uploadFiles, insertFiles} = useEditorUpload<number>({
        image: (url, _file, pos) => insertImages([url], pos),
        file: (data, pos) => {
            const chain = getEditor()?.chain().focus()
            ;(pos === undefined ? chain : chain?.setTextSelection(pos))?.insertContent([
                {type: 'text', text: attachmentTitle(data), marks: [{type: 'link', attrs: {href: data.url}}]},
                {type: 'text', text: ' '},
            ]).run()
        },
    })

    async function link(editor: Editor) {
        if (editor.isActive('link')) {
            editor.chain().focus().extendMarkRange('link').unsetLink().run()
            return
        }
        const {from, to, empty} = editor.state.selection
        const href = (await dialog.input({
            title: $L('链接地址'),
            placeholder: 'https://',
            autofocus: true,
            onOk: value => value.trim() ? undefined : $L('请输入完整的链接地址'),
        }))?.trim()
        if (!href) {
            return
        }
        const chain = editor.chain().focus().setTextSelection({from, to})
        if (empty) {
            chain.insertContent({type: 'text', text: href, marks: [{type: 'link', attrs: {href}}]}).run()
        } else {
            chain.setLink({href}).run()
        }
    }

    /** 预览图片：从 src 这张开始（不传则第一张） */
    function preview(src?: string) {
        const editor = getEditor()
        const list = contentImages(editor?.getHTML() ?? '')
        if (list.length === 0) {
            void dialog.warning($L('没有可预览的图片'))
            return
        }
        previewImage(src ?? list[0]!.src, list)
    }

    function setColor(kind: TextColorKind, color: string) {
        getEditor()?.chain().focus().setTextColor(kind, color).run()
    }

    function run(command: EditorCommand) {
        const editor = getEditor()
        if (!editor) {
            return
        }
        if (command.startsWith('color:')) {
            setColor('color', command.slice(6))
            return
        }
        if (command.startsWith('background:')) {
            setColor('background-color', command.slice(11))
            return
        }
        switch (command) {
            case 'checklist':
                editor.chain().focus().toggleTaskList().run()
                break
            case 'bold':
                editor.chain().focus().toggleBold().run()
                break
            case 'italic':
                editor.chain().focus().toggleItalic().run()
                break
            case 'underline':
                editor.chain().focus().toggleUnderline().run()
                break
            case 'link':
                void link(editor)
                break
            case 'upload':
                void chooseFiles({multiple: true, accept: 'image/*'}).then(files => uploadImages(files))
                break
            case 'file':
                void chooseFiles({multiple: true}).then(files => uploadFiles(files))
                break
            case 'browse':
                browseOpen.value = true
                break
            case 'preview': {
                const node = editor.state.selection.$from.nodeAfter
                preview(node?.type.name === 'image' ? node.attrs['src'] as string : undefined)
                break
            }
        }
    }

    function colorItems(kind: 'color' | 'background'): DropdownOption[] {
        return [
            ...COLORS.map(({name, color}) => ({label: $L(name), color, command: `${kind}:${color}`})),
            {label: $L('清除颜色'), command: `${kind}:`, divided: true},
        ]
    }

    function imageItems(): DropdownOption[] {
        return [
            {label: $L('上传本地图片'), command: 'upload'},
            {label: $L('浏览图片空间'), command: 'browse'},
        ]
    }

    /** 右键菜单（同旧版：清单 | 加粗 斜体 下划线 文字颜色 背景色 | 链接 | 图片 预览图片），extra 追加在最后（历史记录、全屏） */
    function menuItems(extra: DropdownOption[] = []): DropdownOption[] {
        const editor = getEditor()
        const node = editor?.state.selection.$from.nodeAfter
        return [
            {label: $L('清单'), icon: ListChecks, command: 'checklist', checked: editor?.isActive('taskList')},
            {label: $L('加粗'), icon: Bold, command: 'bold', checked: editor?.isActive('bold'), divided: true},
            {label: $L('斜体'), icon: Italic, command: 'italic', checked: editor?.isActive('italic')},
            {label: $L('下划线'), icon: Underline, command: 'underline', checked: editor?.isActive('underline')},
            {label: $L('文字颜色'), icon: Palette, children: colorItems('color')},
            {label: $L('背景颜色'), icon: PaintBucket, children: colorItems('background')},
            {label: editor?.isActive('link') ? $L('取消链接') : $L('链接'), icon: Link, command: 'link', divided: true},
            {
                label: $L('上传图片'),
                icon: Image,
                divided: true,
                children: imageItems(),
            },
            {label: $L('预览图片'), command: 'preview', disabled: node?.type.name !== 'image'},
            ...extra,
        ]
    }

    return {uploading, browseOpen, browsed, run, menuItems, imageItems, colorItems, preview, insertFiles, uploadImages}
}
