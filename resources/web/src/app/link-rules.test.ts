import {describe, expect, it} from 'vitest'
import {linkKind, meetingLinkId} from './link-rules'

const HOST = 'demo.dootask.com'
const site = (path: string) => `https://${HOST}${path}`

describe('linkKind', () => {
    it('按着 Ctrl / ⌘、应用协议、会议地图支付等站点交给系统', () => {
        expect(linkKind(site('/manage/dashboard'), HOST, true)).toEqual({type: 'external'})
        expect(linkKind('mailto:a@b.com', HOST)).toEqual({type: 'external'})
        expect(linkKind('weixin://dl/scan', HOST)).toEqual({type: 'external'})
        expect(linkKind('https://zoom.us/j/123', HOST)).toEqual({type: 'external'})
        expect(linkKind('https://www.amap.com/search', HOST)).toEqual({type: 'external'})
    })

    it('外站用内置窗口', () => {
        expect(linkKind('https://github.com/kuaifan/dootask', HOST)).toEqual({type: 'window'})
        expect(linkKind('not a url', HOST)).toEqual({type: 'window'})
    })

    it('本服务器的下载地址走下载', () => {
        expect(linkKind(site('/uploads/file/a.zip'), HOST)).toEqual({type: 'download'})
        expect(linkKind(site('/api/dialog/msg/download?msg_id=1'), HOST)).toEqual({type: 'download'})
        expect(linkKind(site('/api/file/content?id=1&down=yes'), HOST)).toEqual({type: 'download'})
        expect(linkKind(site('/api/file/content?id=1'), HOST)).toEqual({type: 'window'})
        // 别的服务器的同样路径不算
        expect(linkKind('https://other.com/uploads/a.zip', HOST)).toEqual({type: 'window'})
    })

    it('本服务器的会议链接、邀请链接站内打开', () => {
        expect(linkKind(site('/meeting/123/abc'), HOST)).toEqual({type: 'meeting', meetingId: '123'})
        expect(linkKind(site('/manage/project/invite/xyz'), HOST)).toEqual({type: 'invite', code: 'xyz'})
        expect(linkKind(site('/manage/project/invite?code=xyz'), HOST)).toEqual({type: 'invite', code: 'xyz'})
        expect(linkKind(site('/manage/project/12'), HOST)).toEqual({type: 'window'})
    })
})

describe('meetingLinkId', () => {
    it('只认本服务器 /meeting/数字/分享码', () => {
        expect(meetingLinkId(site('/meeting/123/abc'), HOST)).toBe('123')
        expect(meetingLinkId(site('/meeting/123'), HOST)).toBe('')
        expect(meetingLinkId('https://other.com/meeting/123/abc', HOST)).toBe('')
    })
})
