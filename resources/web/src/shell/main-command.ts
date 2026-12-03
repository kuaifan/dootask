/**
 * 转到主窗口执行的全局命令
 * - Electron 子窗口（应用窗口、外部应用的宿主页）里没有登记的命令交给主窗口执行，并把主窗口提到前面
 *   （如应用在独立窗口里调用 openTask、openDialog，任务和会话在主窗口打开）；参数要能结构化克隆（经主进程广播）
 * - App 应用窗口里没有登记的命令交给原生，由原生转给主页面执行（参数要能转成 JSON）
 * - 浏览器里的 external 应用经桥接页（bridge/）转来的命令：服务端用 WebSocket 推给客户端主窗口（appCommand）；
 *   没有在线的客户端时，桥接页打开主程序的深度链接（地址上的 command 参数，见 app/launch.ts）
 */
import {launchCommand} from '@/app/launch'
import {appWindowToMain, isAppWindow} from '@/platform/app-window'
import {electronBroadcast, electronListen, electronSend} from '@/platform/electron'
import {env} from '@/platform/env'
import {onSocket} from '@/realtime/socket'
import {runCommand, type ShellCommand, type ShellCommands} from './commands'

declare module '@/realtime/socket' {
    interface SocketMessages {
        appCommand: {data: {appid: string, name: string, arg: unknown}}
    }
}

const CHANNEL = 'shell:mainCommand'

/** 应用经桥接页能转来的命令（和服务端 AppBridge::COMMANDS 一致） */
export const BRIDGE_COMMANDS = ['task.open', 'task.add', 'dialog.open', 'dialog.openUser', 'group.create', 'meeting.create', 'meeting.join', 'search.open', 'ai.open', 'microapp.open'] as const satisfies readonly ShellCommand[]

export type BridgeCommand = typeof BRIDGE_COMMANDS[number]

interface MainCommandMessage {
    name: ShellCommand
    arg: unknown
}

function run(name: ShellCommand, arg: unknown): boolean {
    return (runCommand as (name: ShellCommand, arg?: unknown) => boolean)(name, arg)
}

export function isBridgeCommand(name: unknown): name is BridgeCommand {
    return (BRIDGE_COMMANDS as readonly unknown[]).includes(name)
}

/** 执行命令：本窗口没处理时，Electron 子窗口转给主窗口，App 应用窗口转给主页面 */
export function runAppCommand<K extends ShellCommand>(...[name, arg]: undefined extends ShellCommands[K] ? [K, ShellCommands[K]?] : [K, ShellCommands[K]]): void {
    if (run(name, arg)) {
        return
    }
    if (isAppWindow) {
        appWindowToMain({type: 'command', name, arg})
        return
    }
    if (!env.isSubWindow) {
        return
    }
    electronBroadcast(CHANNEL, {name, arg} satisfies MainCommandMessage)
    electronSend('mainWindowActive')
}

/** 主窗口接收子窗口、桥接页转来的命令（主框架里调一次），返回取消函数 */
export function listenMainCommands(): () => void {
    if (!env.isMainWindow) {
        return () => {}
    }
    const offWindow = electronListen<MainCommandMessage>(CHANNEL, ({name, arg}) => {
        run(name, arg)
    })
    const offSocket = onSocket('appCommand', ({data}) => {
        if (isBridgeCommand(data.name) && run(data.name, data.arg)) {
            electronSend('mainWindowActive')
        }
    })
    return () => {
        offWindow()
        offSocket()
    }
}

/**
 * 执行深度链接带来的命令（主框架挂载后调一次）
 * 链接谁都能构造，AI 助手不直接发送，只填进输入框
 */
export function runLaunchCommand(): void {
    if (!launchCommand || !isBridgeCommand(launchCommand.name)) {
        return
    }
    const {name, arg} = launchCommand
    if (name === 'ai.open') {
        run(name, {...arg as ShellCommands['ai.open'], send: false})
        return
    }
    run(name, arg)
}
