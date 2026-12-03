/* eslint-disable local/no-hardcoded-color -- 测的就是内容里的颜色 */
import {Editor} from '@tiptap/core'
import {afterEach, describe, expect, it} from 'vitest'
import {taskEditorExtensions} from './extensions'

let editor: Editor | undefined

function roundTrip(html: string): string {
    editor = new Editor({content: html, extensions: taskEditorExtensions({placeholder: () => ''})})
    return editor.getHTML()
}

afterEach(() => editor?.destroy())

describe('任务描述 schema（与旧版 HTML 兼容）', () => {
    it('清单读写 tox-checklist', () => {
        expect(roundTrip('<ul class="tox-checklist"><li class="tox-checklist--checked">a</li><li>b</li></ul>'))
            .toBe('<ul class="tox-checklist"><li class="tox-checklist--checked"><p>a</p></li><li><p>b</p></li></ul>')
    })

    it('普通列表不当清单', () => {
        expect(roundTrip('<ul><li>a</li></ul>')).toBe('<ul><li><p>a</p></li></ul>')
    })

    it('下划线、颜色写成 span style', () => {
        expect(roundTrip('<p><span style="text-decoration: underline;">u</span><span style="color: rgb(224, 62, 45);">c</span></p>'))
            .toBe('<p><span style="text-decoration: underline;">u</span><span style="color: rgb(224, 62, 45);">c</span></p>')
    })

    it('代码块语言写在 pre 上', () => {
        expect(roundTrip('<pre class="language-javascript"><code>let a</code></pre>'))
            .toBe('<pre class="language-javascript"><code>let a</code></pre>')
    })

    it('图片保留原始尺寸', () => {
        expect(roundTrip('<p><img src="a.png" original-width="10" original-height="20"></p>'))
            .toBe('<p><img src="a.png" original-width="10" original-height="20"></p>')
    })

    it('保留引用与表格，链接新窗口打开，不支持的格式丢掉', () => {
        expect(roundTrip('<p><a href="https://a.com">a</a><s>s</s></p><blockquote><p>q</p></blockquote>'))
            .toBe('<p><a target="_blank" href="https://a.com">a</a>s</p><blockquote><p>q</p></blockquote>')
        expect(roundTrip('<table><tbody><tr><th><p>H</p></th></tr><tr><td><p>V</p></td></tr></tbody></table>'))
            .toContain('<tbody><tr><th><p>H</p></th></tr><tr><td><p>V</p></td></tr></tbody></table>')
    })
})
