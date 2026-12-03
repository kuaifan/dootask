import {describe, expect, it} from 'vitest'
import {timezoneDifference} from './server-time'

describe('timezoneDifference', () => {
    it('同一时区为 0，非法时区按 0', () => {
        const local = Intl.DateTimeFormat().resolvedOptions().timeZone
        expect(timezoneDifference(local)).toBe(0)
        expect(timezoneDifference('Not/AZone')).toBe(0)
    })

    it('按整点算差几小时', () => {
        const now = new Date()
        // 服务器在上海（没有夏令时）比在 UTC 快 8 小时，本地比服务器快的小时数就少 8
        expect(timezoneDifference('UTC', now) - timezoneDifference('Asia/Shanghai', now)).toBe(8)
    })
})
