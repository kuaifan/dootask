import {describe, expect, it} from 'vitest'
import {APP_PUSH_DEFAULTS, CHECKIN_DEFAULTS, clampOffset, decodeCommand, EMAIL_DEFAULTS, fillForm, formatAppPushPreview, LDAP_DEFAULTS, mapSelectPath, parseMapMessage, shiftTime, toMapPoint} from './admin-setting'

describe('fillForm', () => {
    it('按默认值类型整理接口数据', () => {
        const form = fillForm(LDAP_DEFAULTS, {ldap_open: 'open', ldap_port: '636', ldap_host: null, extra: 1})
        expect(form.ldap_open).toBe('open')
        expect(form.ldap_port).toBe(636)
        expect(form.ldap_host).toBe('')
        expect(form.ldap_login_attr).toBe('cn')
        expect('extra' in form).toBe(false)
    })

    it('数组、对象类型不符时用默认值的副本', () => {
        const email = fillForm(EMAIL_DEFAULTS, {msg_unread_time_ranges: '09:00,18:00', msg_unread_user_minute: 0})
        expect(email.msg_unread_time_ranges).toEqual([[]])
        expect(email.msg_unread_time_ranges).not.toBe(EMAIL_DEFAULTS.msg_unread_time_ranges)
        expect(email.msg_unread_user_minute).toBe(0)
        const checkin = fillForm(CHECKIN_DEFAULTS, {locat_bd_lbs_point: {lng: 116.4, lat: 39.9, radius: 300}, locat_amap_point: []})
        expect(checkin.locat_bd_lbs_point).toEqual({lng: 116.4, lat: 39.9, radius: 300})
        expect(checkin.locat_amap_point).toEqual({radius: 500})
    })
})

describe('decodeCommand', () => {
    it('解 base64，不是 base64 时原样返回', () => {
        expect(decodeCommand(btoa('curl -sSL \'x\' | sh'))).toBe('curl -sSL \'x\' | sh')
        expect(decodeCommand('curl -sSL x | sh')).toBe('curl -sSL x | sh')
    })
})

describe('定位签到选点', () => {
    it('选点页地址只在已有中心点时带 point', () => {
        expect(mapSelectPath('baidu', 'ak', {radius: 500})).toBe('../tools/map/select_baidu.html?key=ak&radius=500')
        expect(mapSelectPath('amap', 'k', {lng: 116.4, lat: 39.9, radius: 300})).toBe('../tools/map/select_amap.html?key=k&radius=300&point=116.4%2C39.9')
    })

    it('接口存的字符串点位转成数字，缺经纬度时不带', () => {
        expect(toMapPoint({lng: '108.374333', lat: '22.766935', radius: '200'})).toEqual({lng: 108.374333, lat: 22.766935, radius: 200})
        expect(toMapPoint({radius: 500})).toEqual({radius: 500})
        expect(toMapPoint(undefined)).toEqual({radius: 50})
    })

    it('只认当前地图类型的消息', () => {
        const message = {action: 'baidu_lbs_select_point', longitude: '116.404000', latitude: '39.915000', radius: '800'}
        expect(parseMapMessage('baidu', message)).toEqual({lng: 116.404, lat: 39.915, radius: 800})
        expect(parseMapMessage('amap', message)).toBeNull()
        expect(parseMapMessage('baidu', 'text')).toBeNull()
    })
})

describe('签到时间', () => {
    it('推算最早 / 最晚时刻并标出跨天', () => {
        expect(shiftTime('09:00', 120, -1)).toEqual({time: '07:00', day: 0})
        expect(shiftTime('01:00', 120, -1)).toEqual({time: '23:00', day: -1})
        expect(shiftTime('23:00', 90, 1)).toEqual({time: '00:30', day: 1})
        expect(shiftTime('09:00', 0, -1)).toBeNull()
        expect(shiftTime(undefined, 30, 1)).toBeNull()
    })

    it('提前与延后之和压回到一天减班次时长以内', () => {
        // 9 小时班次，剩 900 分钟，另一边 120 → 最多 779
        expect(clampOffset(800, ['09:00', '18:00'], 120)).toBe(779)
        expect(clampOffset(300, ['09:00', '18:00'], 120)).toBe(300)
        // 跨天班次 22:00–06:00 为 8 小时
        expect(clampOffset(2000, ['22:00', '06:00'], 0)).toBe(959)
        expect(clampOffset(10, ['09:00', '18:00'], 1000)).toBe(0)
        expect(clampOffset(500, [], 0)).toBe(500)
    })
})

describe('APP 推送内容预览', () => {
    const sample = {
        app: '企业IM',
        sender: '张三',
        group: '项目群',
        content: '下午三点开会',
        privacyBody: '您有一条新消息',
    }

    it('完整内容与隐私模式预览正确', () => {
        const full = fillForm(APP_PUSH_DEFAULTS, {})
        expect(formatAppPushPreview(full, sample, false)).toEqual({title: '张三', body: '下午三点开会'})
        expect(formatAppPushPreview(full, sample, true)).toEqual({title: '项目群', body: '张三: 下午三点开会'})

        const privacy = fillForm(APP_PUSH_DEFAULTS, {content_mode: 'privacy'})
        expect(formatAppPushPreview(privacy, sample, false)).toEqual({title: '企业IM', body: '您有一条新消息'})
        expect(formatAppPushPreview(privacy, sample, true)).toEqual({title: '企业IM', body: '您有一条新消息'})
    })

    it('自定义模式支持变量替换、群聊单独模板与空值安全兜底', () => {
        const custom = fillForm(APP_PUSH_DEFAULTS, {
            content_mode: 'custom',
            custom_title: '[{app}] {dialog}',
            custom_content: '{sender}: {content}',
            custom_group_enable: 'open',
            custom_group_title: '{group}',
            custom_group_content: '群内有新消息',
        })
        expect(formatAppPushPreview(custom, sample, false)).toEqual({title: '[企业IM] 张三', body: '张三: 下午三点开会'})
        expect(formatAppPushPreview(custom, sample, true)).toEqual({title: '项目群', body: '群内有新消息'})

        // 模板含字面量占位符不二次替换，渲染为空时安全回退
        const fallback = fillForm(APP_PUSH_DEFAULTS, {
            content_mode: 'custom',
            custom_title: '{group}',
            custom_content: '{group}',
        })
        expect(formatAppPushPreview(fallback, sample, false)).toEqual({title: '企业IM', body: '您有一条新消息'})
        const noInject = fillForm(APP_PUSH_DEFAULTS, {
            content_mode: 'custom',
            custom_title: '{app}',
            custom_content: '{content}',
        })
        expect(formatAppPushPreview(noInject, {...sample, content: '包含 {sender} 字面量'}, false)).toEqual({
            title: '企业IM',
            body: '包含 {sender} 字面量',
        })
    })
})
