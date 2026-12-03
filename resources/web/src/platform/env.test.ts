import {describe, expect, it} from 'vitest'
import {detectEnvironment} from './env'

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

describe('detectEnvironment', () => {
    it('浏览器', () => {
        expect(detectEnvironment(mac, false)).toEqual({shell: 'browser', platform: 'web', isMainWindow: false, isSubWindow: false})
    })

    it('Electron 主窗口 / 子窗口', () => {
        expect(detectEnvironment(`${mac} MainTaskWindow/1.0`, true)).toMatchObject({shell: 'electron', platform: 'mac', isMainWindow: true, isSubWindow: false})
        expect(detectEnvironment(`${win} SubTaskWindow/1.0`, true)).toMatchObject({shell: 'electron', platform: 'win', isMainWindow: false, isSubWindow: true})
    })

    it('App', () => {
        expect(detectEnvironment('Mozilla/5.0 (iPhone) ios_kuaifan_eeui/1.0', false)).toMatchObject({shell: 'app', platform: 'ios'})
        expect(detectEnvironment('Mozilla/5.0 (Linux; Android 14) android_kuaifan_eeui/1.0', false)).toMatchObject({shell: 'app', platform: 'android'})
    })
})
