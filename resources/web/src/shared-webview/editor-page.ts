/**
 * App 原生全屏编辑页（第二个 WebView）：页面整个以 HTML 文本交给原生加载，脚本见 editor-page/
 * - 会话：dialog.editorPage 给页面与转成网页输入框格式的初始内容；dialog.richPreview 把带格式的草稿转成输入栏里的只读预览
 * - 任务描述：task.editorPage 见 task-ops.ts
 */
import {useUserStore} from '@/user/store'
import {composeHtml, type Compose} from './compose'
import {htmlBlocks} from './msg-body'

const SCRIPTS = {
    dialog: () => import('virtual:editor-page/dialog'),
    task: () => import('virtual:editor-page/task'),
}

/** 编辑页的完整 HTML（脚本、样式都在里面） */
export async function editorPage(name: keyof typeof SCRIPTS): Promise<string> {
    const {default: script} = await SCRIPTS[name]()
    return [
        '<!doctype html><html><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">',
        '</head><body><div id="editor"></div>',
        `<script>${script}</script>`,
        '</body></html>',
    ].join('')
}

export function dialogEditorHandlers() {
    return {
        'dialog.editorPage': async (value: Partial<Compose>) => ({page: await editorPage('dialog'), html: composeHtml(value)}),
        'dialog.richPreview': ({html}: {html: unknown}) => htmlBlocks(String(html ?? ''), useUserStore().userId),
    }
}
