/**
 * 复制文本并提示结果（业务代码复制都用这个）
 */
import {$L} from '@/i18n'
import {writeClipboard} from '@/platform/clipboard'
import {toast} from '@/ui/toast'

/** success 传空字符串时成功不提示 */
export async function copyText(text: string, success = $L('复制成功')): Promise<boolean> {
    try {
        await writeClipboard(text)
    } catch (error) {
        console.warn('[copy]', error)
        toast.error($L('复制失败'))
        return false
    }
    if (success) {
        toast.success(success)
    }
    return true
}
