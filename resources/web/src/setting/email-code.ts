/**
 * 邮箱验证码（users/email/send）：发送后 120 秒内不能重发，按钮显示倒计时
 * - type 2：修改邮箱；3：删除帐号
 */
import {computed, onBeforeUnmount, ref} from 'vue'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'

export type EmailCodeType = 2 | 3

const COOLDOWN = 120

export function useEmailCode(type: EmailCodeType) {
    const count = ref(0)
    let timer: ReturnType<typeof setInterval> | undefined

    function stop() {
        clearInterval(timer)
        count.value = 0
    }

    async function send(email: string): Promise<void> {
        if (count.value > 0) {
            return
        }
        try {
            await get('users/email/send', {type, email}, {spinner: true})
        } catch (error) {
            toastApiError(error)
            return
        }
        count.value = COOLDOWN
        timer = setInterval(() => {
            if (--count.value <= 0) {
                stop()
            }
        }, 1000)
    }

    onBeforeUnmount(stop)

    const text = computed(() => count.value > 0 ? $L('(*)秒', count.value) : $L('发送验证码'))

    return {count, text, send, stop}
}

/** 开启注册验证时，修改邮箱、删除帐号要填邮箱验证码 */
export async function fetchRegVerify(): Promise<boolean> {
    const {data} = await get<{reg_verify?: string}>('system/setting/email')
    return data.reg_verify === 'open'
}
