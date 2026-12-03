/**
 * AI 浮动按钮的显示偏好（ai 插件「个人偏好 → 显示悬浮按钮」）
 * - 按账号存在本机 IDB，默认显示；应用经宿主偏好 `ai.float_button` 读写（见 microapp/host-api.ts）
 * - 网页 FloatButton 与 App 原生浮动按钮（shared-webview/assistant.ts 推 assistant.floatVisible）都看它
 * - 读出来之前是 null（还没定）：网页按钮先不画，免得关掉的人刷新时闪一下；原生按钮保持原样
 * - 跟随账号的 watch 放在独立作用域：首次取用可能在组件里（AiAssistant 随登录挂载卸载），不能跟着组件停掉
 */
import {effectScope, readonly, ref, watch} from 'vue'
import {idbGet, idbSet} from '@/storage/idb'
import {useUserStore} from '@/user/store'

type FloatVisibleKey = `aiAssistant.floatButtonVisible.${number}`

declare module '@/storage/idb' {
    interface IdbSchema {
        [key: FloatVisibleKey]: boolean
    }
}

const visible = ref<boolean | null>(null)
let started = false

function keyOf(userId: number): FloatVisibleKey {
    return `aiAssistant.floatButtonVisible.${userId}`
}

/** 当前账号的偏好，null 为还在读（首次取用时开始跟随账号切换读取） */
export function floatButtonVisible() {
    if (!started) {
        started = true
        const user = useUserStore()
        effectScope(true).run(() => watch(() => user.userId, async userId => {
            if (userId <= 0) {
                visible.value = false
                return
            }
            visible.value = null
            const saved = await idbGet(keyOf(userId)).catch(() => undefined)
            if (user.userId === userId) {
                visible.value = saved !== false
            }
        }, {immediate: true}))
    }
    return readonly(visible)
}

/** 读当前账号的偏好（没登录时为 false） */
export async function readFloatVisible(): Promise<boolean> {
    const userId = useUserStore().userId
    return userId > 0 && (await idbGet(keyOf(userId)).catch(() => undefined)) !== false
}

/** 保存当前账号的偏好 */
export async function saveFloatVisible(value: boolean): Promise<void> {
    const userId = useUserStore().userId
    if (userId <= 0) {
        return
    }
    visible.value = value
    await idbSet(keyOf(userId), value)
}
