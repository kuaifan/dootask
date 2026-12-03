/**
 * 调试面板 vConsole：在搜索框输入口令开关（log.o 打开、log.c 关闭），开关状态存 IDB，启动时按状态加载
 */
import {idbGet, idbSet} from '@/storage/idb'
import {loadScript} from '@/utils/load-script'
import {originUrl} from './url'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** open / close */
        logOpen: string
    }
}

interface VConsoleInstance {
    destroy(): void
}

declare global {
    interface Window {
        VConsole?: new () => VConsoleInstance
    }
}

const COMMANDS: Record<string, string> = {'log.o': 'open', 'log.c': 'close'}

let instance: VConsoleInstance | null = null

/** 按存下的开关加载或关闭 */
export async function setupVConsole(): Promise<void> {
    instance?.destroy()
    instance = null
    if (await idbGet('logOpen') !== 'open') {
        return
    }
    try {
        await loadScript(originUrl('js/vconsole.min.js'))
        instance = window.VConsole ? new window.VConsole() : null
    } catch (error) {
        console.warn('[vconsole]', error)
    }
}

/** 是口令时切换开关并返回 true（调用方清空输入框） */
export function vconsoleCommand(text: string): boolean {
    const state = COMMANDS[text]
    if (!state) {
        return false
    }
    idbSet('logOpen', state).then(setupVConsole, error => console.warn('[vconsole]', error))
    return true
}
