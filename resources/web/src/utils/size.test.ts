import {describe, expect, it} from 'vitest'
import {formatSize} from './size'

describe('formatSize', () => {
    it('按 1024 进位，保留两位小数', () => {
        expect(formatSize(0)).toBe('0 B')
        expect(formatSize(512)).toBe('512.00 B')
        expect(formatSize(1536)).toBe('1.50 KB')
        expect(formatSize(5 * 1024 ** 3)).toBe('5.00 GB')
    })
})
