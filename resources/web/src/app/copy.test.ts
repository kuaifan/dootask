import {afterEach, describe, expect, it, vi} from 'vitest'
import {writeClipboard} from '@/platform/clipboard'
import {toast} from '@/ui/toast'
import {copyText} from './copy'

vi.mock('@/platform/clipboard', () => ({writeClipboard: vi.fn()}))
vi.mock('@/ui/toast', () => ({toast: {success: vi.fn(), error: vi.fn()}}))

afterEach(() => {
    vi.clearAllMocks()
})

describe('copyText', () => {
    it('成功提示，可自定义或不提示', async () => {
        expect(await copyText('a')).toBe(true)
        expect(toast.success).toHaveBeenLastCalledWith('复制成功')
        await copyText('a', '已复制链接')
        expect(toast.success).toHaveBeenLastCalledWith('已复制链接')
        await copyText('a', '')
        expect(toast.success).toHaveBeenCalledTimes(2)
    })

    it('失败提示复制失败', async () => {
        vi.mocked(writeClipboard).mockRejectedValueOnce(new Error('x'))
        expect(await copyText('a')).toBe(false)
        expect(toast.error).toHaveBeenCalledWith('复制失败')
    })
})
