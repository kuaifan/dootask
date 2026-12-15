/**
 * 聊天输入框的 Tiptap 编辑器
 * - 格式见 schema.ts（App 全屏编辑页共用）；换行一律拆段 / 拆列表项
 * - 发送键：enterSend 时回车发送、Ctrl/⌘+回车换行，否则反过来；Shift+回车始终换行
 * - 光标在开头按 ↑、在末尾按 ↓ 翻输入历史
 * - 粘贴：带非图片文件时整批交给会话窗口发送；只有图片时以 base64 插进输入框（后端会转存），和旧版一样；不支持文件夹
 */
import {Editor, Extension, type EditorOptions} from '@tiptap/core'
import {CharacterCount, Placeholder} from '@tiptap/extensions'
import type {SuggestionOptions} from '@tiptap/suggestion'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {clipboardFiles, hasFolder, preferHtmlPaste} from '@/utils/upload'
import {ChatMention, MENTION_CHARS} from './mention'
import {chatSchema} from './schema'

export interface ChatEditorOptions {
    content: string
    placeholder: () => string
    maxlength?: number
    editable: boolean
    /** 回车发送（否则 Ctrl/⌘+回车发送） */
    enterSend: () => boolean
    /** App 上回车发送时键盘显示"发送"键 */
    enterKeyHint?: boolean
    onSend: () => void
    /** Esc：返回 true 表示已处理 */
    onEscape?: () => boolean
    /** 翻历史：返回 true 表示已处理 */
    onHistory?: (direction: 'up' | 'down') => boolean
    onPasteFiles?: (files: File[]) => void
    /** 各触发字符（@ # ~ % /）的提及列表配置，不传则没有提及 */
    suggestion?: (char: string) => Omit<SuggestionOptions, 'editor' | 'char'>
    onUpdate?: EditorOptions['onUpdate']
    onFocus?: EditorOptions['onFocus']
    onBlur?: EditorOptions['onBlur']
    onSelectionUpdate?: EditorOptions['onSelectionUpdate']
}

/** 拆段 / 拆列表项（同 Enter 的默认行为） */
function splitBlock(editor: Editor): boolean {
    return editor.commands.first(({commands}) => [
        () => commands.splitListItem('listItem'),
        () => commands.splitListItem('taskItem'),
        () => commands.newlineInCode(),
        () => commands.createParagraphNear(),
        () => commands.liftEmptyBlock(),
        () => commands.splitBlock(),
    ])
}

function atStart(editor: Editor): boolean {
    const {selection} = editor.state
    return selection.empty && selection.from <= 1 + (selection.$from.depth - 1)
}

function atEnd(editor: Editor): boolean {
    const {selection, doc} = editor.state
    return selection.empty && selection.to >= doc.content.size - selection.$to.depth
}

function readImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
    })
}

export function createChatEditor(options: ChatEditorOptions): Editor {
    const keys = Extension.create({
        name: 'chatKeys',
        // 高于自带键位（100）才能接管回车；低于提及（mention.ts），提及列表开着时回车、上下键先给列表
        priority: 105,
        addKeyboardShortcuts() {
            const send = () => {
                options.onSend()
                return true
            }
            return {
                'Enter': ({editor}) => options.enterSend() ? send() : splitBlock(editor),
                'Mod-Enter': ({editor}) => options.enterSend() ? splitBlock(editor) : send(),
                'Shift-Enter': ({editor}) => splitBlock(editor),
                'Escape': () => options.onEscape?.() ?? false,
                'ArrowUp': ({editor}) => atStart(editor) && (options.onHistory?.('up') ?? false),
                'ArrowDown': ({editor}) => atEnd(editor) && (options.onHistory?.('down') ?? false),
            }
        },
    })

    const editor: Editor = new Editor({
        content: options.content,
        editable: options.editable,
        extensions: [
            ...chatSchema(),
            Placeholder.configure({placeholder: () => options.placeholder()}),
            CharacterCount.configure({limit: options.maxlength ?? null}),
            ...(options.suggestion
                ? [ChatMention.configure({
                        deleteTriggerWithBackspace: true,
                        suggestions: [...MENTION_CHARS, '/'].map(char => ({...options.suggestion!(char), char})),
                    })]
                : []),
            keys,
        ],
        editorProps: {
            attributes: {
                ...(options.enterKeyHint ? {enterkeyhint: 'send'} : {}),
            },
            handlePaste(_view, event) {
                const files = clipboardFiles(event.clipboardData)
                if (files.length === 0) {
                    return false
                }
                if (hasFolder(event.clipboardData)) {
                    void dialog.warning($L('暂不支持粘贴文件夹。'))
                    return true
                }
                if (files.some(file => !file.type.startsWith('image/'))) {
                    options.onPasteFiles?.(files)
                    return true
                }
                if (preferHtmlPaste(event.clipboardData, files)) {
                    return false
                }
                void Promise.all(files.map(readImage)).then(sources => {
                    editor.chain().focus().insertContent(sources.map(src => ({type: 'image', attrs: {src}}))).run()
                })
                return true
            },
        },
        onUpdate: options.onUpdate,
        onFocus: options.onFocus,
        onBlur: options.onBlur,
        onSelectionUpdate: options.onSelectionUpdate,
    })
    return editor
}
