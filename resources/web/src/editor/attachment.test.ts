import {describe, expect, it} from 'vitest'
import {attachmentTitle} from './attachment'

describe('attachmentTitle', () => {
    it('有精确字节数时优先按 bytes 显示，避免小文件按 KB 折算误差', () => {
        expect(attachmentTitle({url: '/a.txt', name: '说明.txt', size: 0.01, bytes: 11})).toBe('说明.txt (11.00 B)')
        expect(attachmentTitle({url: '/b.txt', name: 'b.txt', size: 1.5})).toBe('b.txt (1.50 KB)')
    })
})
