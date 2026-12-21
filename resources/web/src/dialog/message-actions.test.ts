import {describe, expect, it} from 'vitest'
import {normalizeCopiedText} from './message-actions'

describe('normalizeCopiedText', () => {
    it('非 Markdown 消息统一换行符并压平段落/列表间的双换行', () => {
        expect(normalizeCopiedText('第一行\r\n\r\n第二行\n\n第三行\n', false)).toBe('第一行\n第二行\n第三行')
    })

    it('Markdown 消息保留段落间单个空行，压缩多余连续空行', () => {
        expect(normalizeCopiedText('标题\n\n\n\n正文\r\n\r\n列表\n', true)).toBe('标题\n\n正文\n\n列表')
    })
})
