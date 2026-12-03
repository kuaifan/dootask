import {describe, expect, it} from 'vitest'
import {formatTextMessage} from './text-format'

const remote = 'http://localhost:3000/'

describe('文本消息格式化', () => {
    it('压缩空行、补空段落、换掉 &nbsp; 和 {{RemoteURL}}', () => {
        expect(formatTextMessage('<p>a&nbsp;b</p>\n\n\n\n<p></p>', 1)).toBe('<p>a b</p>\n\n<p><br/></p>')
        expect(formatTextMessage('<a href="{{RemoteURL}}x">x</a>', 1)).toBe(`<a href="${remote}x">x</a>`)
    })

    it('@我 高亮，@别人不变', () => {
        expect(formatTextMessage('<span class="mention user" data-id="7">@a</span><span class="mention user" data-id="8">@b</span>', 7))
            .toBe('<span class="mention me" data-id="7">@a</span><span class="mention user" data-id="8">@b</span>')
    })

    it('标签外的地址变成链接，标签里、已有链接里的不动', () => {
        expect(formatTextMessage('<p>看 https://a.com/x?y=1 吧</p>', 1)).toBe('<p>看 <a href="https://a.com/x?y=1" target="_blank">https://a.com/x?y=1</a> 吧</p>')
        expect(formatTextMessage('<a href="https://a.com">https://a.com</a>', 1)).toBe('<a href="https://a.com">https://a.com</a>')
    })

    it('图片按尺寸缩放，没尺寸的包一层', () => {
        expect(formatTextMessage('<img class="browse" src="https://b.com/a.png" width="440" height="220">', 1))
            .toBe('<img class="browse" style="width:220px;height:110px" src="https://b.com/a.png" original-width="440" original-height="220">')
        expect(formatTextMessage('<img src="https://b.com/a.png">', 1)).toBe('<div class="no-size-image"><img src="https://b.com/a.png"></div>')
    })
})
