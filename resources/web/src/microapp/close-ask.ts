/**
 * 关闭询问的规则（contract 第 4.5.2 节），容器（host.ts）和外部应用宿主页（InjectHostPage.vue）共用
 * - 应用回复 false 或字符串才算拦住；其他值、抛错、2 秒没回复（protocol.ts 的 ask 超时）都放行
 * - 拦住时 confirm 为真弹确认，用户选「关闭」照样关；后台满了挤掉应用时不弹确认，拦住就算拦住
 */
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'

export async function closeAllowed(ask: () => Promise<unknown>, confirm: boolean): Promise<boolean> {
    const answer = await ask().catch(() => undefined)
    if (answer !== false && typeof answer !== 'string') {
        return true
    }
    if (!confirm) {
        return false
    }
    const reason = typeof answer === 'string' && answer.trim() ? answer.trim() : $L('应用里可能有未保存的内容')
    return dialog.confirm({title: $L('关闭应用'), content: $L('(*)，确定关闭？', reason), okText: $L('关闭'), okType: 'danger'})
}
