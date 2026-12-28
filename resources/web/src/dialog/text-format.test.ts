import {describe, expect, it} from 'vitest'
import {formatTextMessage} from './text-format'

const remote = 'http://localhost:3000/'

describe('文本消息格式化', () => {
    it('压缩空行、补空段落、换掉 &nbsp; 和 {{RemoteURL}}', () => {
        expect(formatTextMessage('<p>a&nbsp;b</p>\n\n\n\n<p></p>', 1)).toBe('<p>a b</p>\n\n<p><br></p>')
        expect(formatTextMessage('<a href="{{RemoteURL}}x">x</a>', 1)).toBe(`<a href="${remote}x">x</a>`)
    })

    it('@我 高亮，@别人不变', () => {
        expect(formatTextMessage('<span class="mention user" data-id="7">@a</span><span class="mention user" data-id="8">@b</span>', 7))
            .toBe('<span class="mention me" data-id="7">@a</span><span class="mention user" data-id="8">@b</span>')
    })

    it('标签外的地址变成带 rel="noopener noreferrer" 的链接，标签里、已有链接里的不动', () => {
        expect(formatTextMessage('<p>看 https://a.com/x?y=1 吧</p>', 1)).toBe('<p>看 <a href="https://a.com/x?y=1" target="_blank" rel="noopener noreferrer">https://a.com/x?y=1</a> 吧</p>')
        expect(formatTextMessage('<a href="https://a.com">https://a.com</a>', 1)).toBe('<a href="https://a.com">https://a.com</a>')
    })

    it('图片按尺寸缩放，没尺寸的包一层', () => {
        expect(formatTextMessage('<img class="browse" src="https://b.com/a.png" width="440" height="220">', 1))
            .toBe('<img class="browse" style="width:220px;height:110px" src="https://b.com/a.png" original-width="440" original-height="220">')
        expect(formatTextMessage('<img src="https://b.com/a.png">', 1)).toBe('<div class="no-size-image"><img src="https://b.com/a.png"></div>')
    })

    it('保留任务/文件/汇报胶囊、表情包、待办清单与微应用属性', () => {
        const input = [
            '<p><span class="mention task" data-id="42">#需求</span> ',
            '<a class="mention file" href="{{RemoteURL}}single/file/f1" target="_blank">~附件</a> ',
            '<a class="mention report" href="{{RemoteURL}}single/report/detail/r1" target="_blank">%日报</a></p>',
            '<p><img class="emoticon" data-asset="default" data-name="微笑" src="images/emoticon/default/smile.png" width="300" height="300"></p>',
            '<ol><li data-list="checked">项1</li><li data-list="unchecked">项2</li></ol>',
            '<div class="open-micro-app" data-app-id="okr" data-app-key="details" data-app-query="{&quot;id&quot;:5}">OKR</div>',
        ].join('')
        const result = formatTextMessage(input, 1)
        expect(result).toContain('<span class="mention task" data-id="42">#需求</span>')
        expect(result).toContain(`<a class="mention file" href="${remote}single/file/f1" target="_blank">~附件</a>`)
        expect(result).toContain(`<a class="mention report" href="${remote}single/report/detail/r1" target="_blank">%日报</a>`)
        expect(result).toContain('class="emoticon"')
        expect(result).toContain('data-asset="default"')
        expect(result).toContain('style="width:150px;height:150px"')
        expect(result).toContain('<li data-list="checked">项1</li>')
        expect(result).toContain('data-app-id="okr"')
    })

    it('彻底拦截富文本消息中的各类 XSS 攻击载荷', () => {
        const payloads = [
            '<p>你好</p><script>alert(1)</script>',
            '<img src="https://b.com/a.png" onerror="alert(1)" width="200" height="100">',
            '<img src="javascript:alert(1)" width="200" height="100">',
            '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+">',
            '<a href="javascript:alert(1)" onclick="alert(2)">点击</a>',
            '<svg onload="alert(1)"></svg>',
            '<iframe src="https://evil.com" srcdoc="<script>alert(1)</script>"></iframe>',
            '<div style="background:url(javascript:alert(1));width:expression(alert(1))">内容</div>',
        ]
        for (const payload of payloads) {
            const output = formatTextMessage(payload, 1)
            expect(output).not.toMatch(/<script|<svg|<iframe/i)
            expect(output).not.toMatch(/\bon\w+\s*=/i)
            expect(output).not.toContain('javascript:')
            expect(output).not.toContain('expression(')
            expect(output).not.toContain('data:image/svg+xml')
        }
        expect(formatTextMessage('<p>你好</p><script>alert(1)</script>', 1)).toBe('<p>你好</p>')
        expect(formatTextMessage('<img src="https://b.com/a.png" onerror="alert(1)" width="200" height="100">', 1))
            .toBe('<img style="width:200px;height:100px" src="https://b.com/a.png" original-width="200" original-height="100">')
    })
})
