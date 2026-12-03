/**
 * 网页里要打开新窗口的链接怎么打开（纯判断，执行见 links.ts）
 * - external：交给系统（按住 Ctrl / ⌘、应用协议、内置浏览器用不了的会议 / 地图 / 支付等站点）
 * - download：本服务器的下载地址，走下载
 * - meeting：本服务器的会议链接（/meeting/频道ID/分享码），站内加入会议
 * - invite：本服务器的项目邀请链接，站内邀请弹窗
 * - window：其余用内置窗口打开
 */

export type LinkKind = {type: 'external' | 'download' | 'window'} | {type: 'meeting', meetingId: string} | {type: 'invite', code: string}

const APP_PROTOCOLS = [
    'thunder:', 'ed2k:', 'magnet:',
    'weixin:', 'alipays:', 'mqq:', 'dingtalk:',
    'baidumap:', 'iosamap:', 'androidamap:',
    'tel:', 'sms:', 'mailto:', 'market:', 'intent:',
    'taobao:', 'tmall:', 'jd:', 'pinduoduo:',
    'vnd.youtube:', 'zhihu:', 'bilibili:', 'snssdk1128:', 'kwai:',
    'fb:', 'twitter:', 'instagram:', 'linkedin:',
]

/** 地址里含这些片段时交给系统浏览器（内置浏览器用不了摄像头 / 麦克风、系统支付、应用商店等） */
const EXTERNAL_SITES = [
    // 视频会议
    'zoom.us', 'meeting.tencent.com', 'teams.microsoft.com', 'meet.google.com', 'meeting.feishu.cn',
    'meeting.dingtalk.com', 'webex.com', 'bluejeans.com', 'goto.com', 'gotomeeting.com', '8x8.vc',
    'meet.jit.si', 'jitsi.baidu.com', 'whereby.com', 'lifesize.com', 'starleaf.com', 'classroomscreen.com',
    'bigbluebutton.org', 'matrix.to', 'meetings.vonage.com', 'voovmeeting.com', 'skype.com',
    // 地图
    'maps.google.com', 'maps.apple.com', 'amap.com', 'map.baidu.com', 'map.qq.com', 'mapurl.cn',
    // 支付
    'alipay.com', 'pay.weixin.qq.com', 'paypal.com/cgi-bin', 'checkout.stripe.com', 'pay.google.com',
    'pay.qq.com', 'pay.baidu.com',
    // 应用商店
    'apps.apple.com', 'play.google.com', 'itunes.apple.com', 'apps.samsung.com', 'microsoft.com/store',
    'amazon.com/apps', 'apk.qq.com', 'app.mi.com', 'app.hicloud.com',
    // 网盘
    'pan.baidu.com', 'aliyundrive.com', 'drive.google.com', 'onedrive.live.com', 'xunlei.com',
    // 即时通讯
    'wx.qq.com', 'im.qq.com', 'web.whatsapp.com', 'web.telegram.org', 'discord.com/channels',
    'messenger.com/call', 'workspace.dingtalk.com',
    // 直播
    'douyin.com/live', 'live.kuaishou.com', 'live.bilibili.com', 'douyu.com/room', 'yy.com/x/',
    'inke.cn/live', 'facebook.com/live', 'instagram.com/live', 'youtube.com/live', 'twitch.tv/live',
]

const DOWNLOAD_PATHS = [
    '/uploads',
    '/api/dialog/msg/download',
    '/api/project/task/filedown',
    '/api/file/download/pack',
    '/api/project/task/down',
    '/api/system/checkin/down',
]

function parseUrl(url: string): URL | null {
    try {
        return new URL(url)
    } catch {
        return null
    }
}

function isDownload({pathname, searchParams}: URL): boolean {
    return DOWNLOAD_PATHS.some(path => pathname.startsWith(path))
        || (pathname.startsWith('/api/file/content') && searchParams.get('down') === 'yes')
}

/** 本服务器会议链接里的频道 ID，不是时为空（App 原生会话页点链接也用） */
export function meetingLinkId(url: string, serverHost: string): string {
    const parsed = parseUrl(url)
    if (parsed?.host !== serverHost) {
        return ''
    }
    return parsed.pathname.match(/^\/meeting\/(\d+)\/\S+$/)?.[1] ?? ''
}

/**
 * @param serverHost 服务器的 host（含端口）
 * @param modifier 点链接时按着 Ctrl / ⌘
 */
export function linkKind(url: string, serverHost: string, modifier = false): LinkKind {
    const lower = url.toLowerCase()
    if (modifier || APP_PROTOCOLS.some(protocol => lower.startsWith(protocol)) || EXTERNAL_SITES.some(site => lower.includes(site))) {
        return {type: 'external'}
    }
    const parsed = parseUrl(url)
    if (parsed?.host !== serverHost) {
        return {type: 'window'}
    }
    if (isDownload(parsed)) {
        return {type: 'download'}
    }
    const meetingId = meetingLinkId(url, serverHost)
    if (meetingId) {
        return {type: 'meeting', meetingId}
    }
    // manage/project/invite/xxx 或 manage/project/invite?code=xxx
    if (/^\/manage\/project\/invite/.test(parsed.pathname)) {
        return {type: 'invite', code: parsed.pathname.split('/')[4] || parsed.searchParams.get('code') || ''}
    }
    return {type: 'window'}
}
