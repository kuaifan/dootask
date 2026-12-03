import {describe, expect, it, vi} from 'vitest'
import {deviceMatch, intersects, type LicenseData, offlineValid, onlineAlert, onlineHealth} from './license'

vi.mock('@/i18n', () => ({$L: (text: string, ...args: unknown[]) => args.reduce<string>((s, arg) => s.replace('(*)', String(arg)), text)}))

function license(patch: Partial<LicenseData> = {}): LicenseData {
    return {
        license: 'xxx',
        info: {sn: 'SN1', mac: ['M1'], people: 50},
        macs: ['M1', 'M2'],
        doo_sn: 'SN1',
        user_count: 3,
        error: [],
        online: {mode: 'offline'},
        ...patch,
    }
}

describe('License 匹配与告警', () => {
    it('intersects 单值与列表混用', () => {
        expect(intersects('a', ['b', 'a'])).toBe(true)
        expect(intersects(['x'], 'y')).toBe(false)
    })

    it('有效离线授权：付费档且 SN、MAC 都与本机一致', () => {
        expect(offlineValid(license())).toBe(true)
        expect(offlineValid(license({info: {sn: 'SN1', mac: ['M1'], people: 3}}))).toBe(false)
        expect(offlineValid(license({doo_sn: 'SN2'}))).toBe(false)
        expect(offlineValid(license({license: ' '}))).toBe(false)
        expect(offlineValid(license({online: {mode: 'online'}}))).toBe(false)
    })

    it('License 未取到时 SN / MAC 当作一致', () => {
        expect(deviceMatch(license({info: {}}))).toEqual({sn: true, mac: true})
    })

    it('在线告警按 SN 不符 → 冻结 → MAC 变化 → 即将到期的优先级', () => {
        const online = {mode: 'online' as const, status: 'active' as const}
        expect(onlineAlert(license({online}))).toBeNull()
        expect(onlineAlert(license({online, doo_sn: 'SN2'}))).toMatchObject({type: 'danger', relogin: true})
        expect(onlineAlert(license({online: {...online, status: 'frozen'}, macs: ['M9']}))?.title).toBe('在线授权已过期')
        expect(onlineAlert(license({online, macs: ['M9']}))?.title).toBe('检测到网卡（MAC）变化')
        expect(onlineAlert(license({online: {...online, status: 'reminder', error_count: 2}}))?.title).toBe('续期失败，请检查网络')
        expect(onlineHealth(license({online: {...online, status: 'reminder'}}))).toBe('warning')
        expect(onlineHealth(license({online: {...online, status: 'revoked'}}))).toBe('error')
    })
})
