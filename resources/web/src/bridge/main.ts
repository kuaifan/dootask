/**
 * 浏览器桥接页 /bridge（contract 第 3.4、6.2 节 bridge 通道）：外部应用页面里的 SDK 插入的隐藏 iframe
 * - SDK 先发 launch（带 launch_code，或不带表示沿用上次的），桥接页换成凭证后启动宿主会话，之前收到的协议消息排队
 * - 凭证存在本页的 localStorage（第三方 iframe 的存储按应用站点分区），按应用页面的 origin 分开
 * - 换凭证要在 i18n 加载前完成（语言跟打开时的主程序一致），所以本模块不导入 i18n 和接口层，换取直接用 fetch
 */
import {PROTOCOL_VERSION} from '@/microapp/protocol'
import type {BridgeRecord, BridgeLink} from './types'

const STORAGE_PREFIX = 'dootask_bridge:'

const SETTING_KEYS = {
    language: '__system:languageName__',
    theme: '__system:themeConf__',
} as const

let origin = ''
let receive: ((message: unknown) => void) | null = null
const queue: unknown[] = []

function post(message: Record<string, unknown>) {
    window.parent.postMessage({dootask: PROTOCOL_VERSION, ...message}, origin)
}

function fail(message: string) {
    post({kind: 'bridge', action: 'fail', message})
}

function readRecord(): BridgeRecord | null {
    try {
        const record: unknown = JSON.parse(localStorage.getItem(STORAGE_PREFIX + origin) ?? 'null')
        return record && typeof record === 'object' ? record as BridgeRecord : null
    } catch {
        return null
    }
}

function saveRecord(record: BridgeRecord) {
    localStorage.setItem(STORAGE_PREFIX + origin, JSON.stringify(record))
}

function clearRecord() {
    localStorage.removeItem(STORAGE_PREFIX + origin)
}

interface ExchangeData {
    appid: string
    key: string
    theme: string
    language: string
    token: string
    expires_in: number
    bridge_token: string
}

async function exchange(code: string): Promise<BridgeRecord> {
    const response = await fetch(new URL('api/apps/launch/exchange', window.systemInfo.origin), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'version': window.systemInfo.version, 'platform': 'web'},
        body: JSON.stringify({code, origin}),
    })
    const {ret, msg, data} = await response.json() as {ret: number, msg: string, data: ExchangeData}
    if (ret !== 1) {
        throw new Error(msg)
    }
    return {
        appid: data.appid,
        key: data.key,
        theme: data.theme,
        language: data.language,
        token: data.token,
        expiredAt: Date.now() + data.expires_in * 1000,
        bridgeToken: data.bridge_token,
    }
}

async function launch(code: unknown) {
    let record: BridgeRecord | null
    try {
        record = typeof code === 'string' && code ? await exchange(code) : readRecord()
    } catch (error) {
        fail(error instanceof Error ? error.message : String(error))
        return
    }
    if (!record) {
        fail('No launch code, please open the app from DooTask')
        return
    }
    saveRecord(record)
    localStorage.setItem(SETTING_KEYS.language, record.language)
    localStorage.setItem(SETTING_KEYS.theme, record.theme)
    const link: BridgeLink = {record, post, save: saveRecord, clear: clearRecord}
    let started: (message: unknown) => void
    try {
        const {startBridge} = await import('./start')
        started = await startBridge(link)
    } catch (error) {
        fail(error instanceof Error ? error.message : String(error))
        return
    }
    receive = started
    queue.splice(0).forEach(started)
}

window.addEventListener('message', event => {
    if (event.source !== window.parent || event.source === window) {
        return
    }
    const data: unknown = event.data
    const isLaunch = !!data && typeof data === 'object' && (data as Record<string, unknown>).kind === 'bridge' && (data as Record<string, unknown>).action === 'launch'
    if (isLaunch) {
        // 只认第一次 launch，之后只收这个 origin 的消息
        if (!origin) {
            origin = event.origin
            void launch((data as Record<string, unknown>).code)
        }
        return
    }
    if (!origin || event.origin !== origin) {
        return
    }
    if (receive) {
        receive(data)
    } else {
        queue.push(data)
    }
})
