/**
 * 桌面 MCP 服务器（仅 Electron 主窗口）：外部 AI 工具经 http://localhost:22224/mcp 调用 DooTask 接口
 * - 服务器跑在主进程（electron/lib/mcp.js），开关状态存 IDB，主窗口进入管理页时按状态通知主进程启停
 * - 主进程的工具调接口时经 window.__mcpRequest 走网页的 request()（带登录态、加解密、登录失效框）
 */
import {onScopeDispose, ref} from 'vue'
import {ApiError, request} from '@/api/client'
import {electronSend, setElectronCallback} from '@/platform/electron'
import {env, isElectron} from '@/platform/env'
import {idbGet, idbSet} from '@/storage/idb'

interface McpServerStatus {
    running: 'running' | 'stopped'
}

declare module '@/storage/idb' {
    interface IdbSchema {
        mcpServerStatus: McpServerStatus
    }
}

/** 主进程拿到的接口结果：成功给 data，失败给 error（ret / data 留给工具处理多开始 / 结束状态等） */
export type McpRequestResult = {data: unknown} | {error: string, ret?: number, data?: unknown}

declare module '@/platform/electron' {
    interface ElectronCallbacks {
        /** 桌面 MCP 服务器调接口（electron/lib/mcp.js） */
        __mcpRequest(method: string, path: string, data: Record<string, unknown>): Promise<McpRequestResult>
    }
}

export const MCP_SERVER_URL = 'http://localhost:22224/mcp'

export const mcpRunning = ref(false)

export function setMcpRunning(running: boolean) {
    mcpRunning.value = running
    const status: McpServerStatus = {running: running ? 'running' : 'stopped'}
    void idbSet('mcpServerStatus', status)
    electronSend('mcpServerToggle', status)
}

/** 结果要经 executeJavaScript 传回主进程，转成纯 JSON */
function plain(value: unknown): unknown {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

async function mcpRequest(method: string, path: string, data: Record<string, unknown>): Promise<McpRequestResult> {
    try {
        const result = await request(path, {method: method.toLowerCase() === 'post' ? 'post' : 'get', data})
        return {data: plain(result.data)}
    } catch (error) {
        if (error instanceof ApiError) {
            return {error: error.message || 'API request failed', ret: error.ret, data: plain(error.data)}
        }
        return {error: error instanceof Error && error.message ? error.message : 'API request failed'}
    }
}

/** 管理页（登录后）调用：恢复上次的开关状态并提供接口桥 */
export function useMcpServer() {
    if (!isElectron || !env.isMainWindow) {
        return
    }
    onScopeDispose(setElectronCallback('__mcpRequest', mcpRequest))
    void idbGet('mcpServerStatus').catch(() => undefined).then(status => {
        setMcpRunning(status?.running === 'running')
    })
}
