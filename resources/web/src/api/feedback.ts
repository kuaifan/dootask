/**
 * 接口报错的统一提示：弹错误框（或轻提示）；全局已处理过的（登录失效、网络异常）不再弹
 */
import {ApiError} from './client'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'

export function alertApiError(error: unknown): void {
    if (error instanceof ApiError) {
        if (!error.handled) {
            void dialog.error(error.message)
        }
        return
    }
    console.warn(error)
}

/** 同上，改用轻提示（不打断操作的小失败，如设置提醒时间） */
export function toastApiError(error: unknown): void {
    if (error instanceof ApiError) {
        if (!error.handled) {
            toast.error(error.message)
        }
        return
    }
    console.warn(error)
}
