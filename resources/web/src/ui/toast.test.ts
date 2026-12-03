import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {h} from 'vue'
import {closeToast, notice, pauseToast, resumeToast, toast, toastState} from './toast'

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    for (const item of [...toastState.toasts, ...toastState.notices]) {
        closeToast(item.id)
    }
    vi.useRealTimers()
})

describe('toast', () => {
    it('2.5 秒后自动关闭', () => {
        toast.success('保存成功')
        expect(toastState.toasts).toHaveLength(1)
        vi.advanceTimersByTime(2499)
        expect(toastState.toasts).toHaveLength(1)
        vi.advanceTimersByTime(1)
        expect(toastState.toasts).toHaveLength(0)
    })

    it('相同内容不叠加，跳一下并重新计时', () => {
        toast.info('已复制')
        vi.advanceTimersByTime(2000)
        toast.info('已复制')
        expect(toastState.toasts).toHaveLength(1)
        expect(toastState.toasts[0]!.bump).toBe(1)
        vi.advanceTimersByTime(2000)
        expect(toastState.toasts).toHaveLength(1)
    })

    it('带按钮的显示 5 秒，且不与相同文字合并', () => {
        const action = {label: '撤销', onClick: () => {}}
        toast.success('已归档', action)
        toast.success('已归档', action)
        expect(toastState.toasts).toHaveLength(2)
        vi.advanceTimersByTime(4999)
        expect(toastState.toasts).toHaveLength(2)
        vi.advanceTimersByTime(1)
        expect(toastState.toasts).toHaveLength(0)
    })

    it('最多 5 条，超出时关掉最早的', () => {
        for (let i = 0; i < 7; i++) {
            toast.info(`第 ${i} 条`)
        }
        expect(toastState.toasts.map(item => item.text)).toEqual(['第 2 条', '第 3 条', '第 4 条', '第 5 条', '第 6 条'])
    })
})

describe('notice', () => {
    it('默认标题，错误通知 6 秒', () => {
        notice.error('上传失败')
        expect(toastState.notices[0]).toMatchObject({title: '温馨提示', desc: '上传失败', type: 'error'})
        vi.advanceTimersByTime(5999)
        expect(toastState.notices).toHaveLength(1)
        vi.advanceTimersByTime(1)
        expect(toastState.notices).toHaveLength(0)
    })

    it('暂停期间不关闭，继续后按剩余时间计', () => {
        notice.success({title: '导出完成', duration: 4})
        const id = toastState.notices[0]!.id
        vi.advanceTimersByTime(3000)
        pauseToast(id)
        vi.advanceTimersByTime(10000)
        expect(toastState.notices).toHaveLength(1)
        resumeToast(id)
        vi.advanceTimersByTime(999)
        expect(toastState.notices).toHaveLength(1)
        vi.advanceTimersByTime(1)
        expect(toastState.notices).toHaveLength(0)
    })

    it('duration 为 0 不自动关闭', () => {
        notice.warning({desc: '常驻', duration: 0})
        vi.advanceTimersByTime(60000)
        expect(toastState.notices).toHaveLength(1)
    })

    it('消息通知：新的替换旧的，不影响其他通知，默认 6 秒', () => {
        const avatar = () => h('i')
        notice.warning('提醒')
        notice.message({title: '研发群', desc: '你好', avatar, onClick: () => {}})
        notice.message({title: '张三', desc: '在吗', avatar, onClick: () => {}})
        expect(toastState.notices.map(item => item.title)).toEqual(['温馨提示', '张三'])
        vi.advanceTimersByTime(5999)
        expect(toastState.notices).toHaveLength(1)
        vi.advanceTimersByTime(1)
        expect(toastState.notices).toHaveLength(0)
    })
})
