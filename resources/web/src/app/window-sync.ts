/**
 * Electron 多窗口数据同步（广播频道 syncDispatch）
 *
 * 每个窗口各连一条 WebSocket，服务端推送只跳过发起请求的那条连接，所以别的窗口缺的只是本窗口自己写进 store 的数据
 * （接口返回、草稿等本地状态）。store 写完后把写入结果广播出去，其他窗口按原样写入：
 *
 *     const remote = windowSync('task', {
 *         put(list: Task[]) { putRecords(tasks, list); persist() },
 *         remove(ids: number[]) { ... },
 *     })
 *     // save 写完后
 *     remote.put(changed)
 *
 * - 收到方只写数据，不跑拉取、刷新统计等副作用（发起方跑了，结果会再同步过来）；收到方写入期间不再广播
 * - 实时推送同步分发期间不广播（每个窗口都收到了同一条推送）
 * - 参数要能 JSON 序列化（响应式对象会被拷贝成普通对象）
 * - 不在 Electron 里时广播为空操作
 */
import type {Ref} from 'vue'
import {electronBroadcast, electronListen} from '@/platform/electron'
import {isElectron} from '@/platform/env'
import {isSocketDispatching} from '@/realtime/socket'

const CHANNEL = 'syncDispatch'

type Handler = (...args: never[]) => void

interface SyncPayload {
    name: string
    method: string
    args: unknown[]
}

const registry = new Map<string, Record<string, Handler>>()
let applying = false

electronListen<SyncPayload>(CHANNEL, ({name, method, args}) => {
    const handler = registry.get(name)?.[method]
    if (!handler) {
        return
    }
    applying = true
    try {
        (handler as (...values: unknown[]) => void)(...args)
    } finally {
        applying = false
    }
})

/**
 * 登记收到方的写入函数（同名后登记的覆盖先登记的），返回同签名的广播函数
 */
export function windowSync<H extends Record<string, Handler>>(name: string, handlers: H): H {
    registry.set(name, handlers)
    const senders: Record<string, Handler> = {}
    for (const method of Object.keys(handlers)) {
        senders[method] = (...args: unknown[]) => {
            if (isElectron && !applying && !isSocketDispatching()) {
                electronBroadcast(CHANNEL, {name, method, args: JSON.parse(JSON.stringify(args))} satisfies SyncPayload)
            }
        }
    }
    return senders as H
}

/** 按键整条替换或追加，返回新增的条数 */
export function putRecords<T>(list: Ref<T[]>, items: readonly T[], key: (item: T) => unknown = item => (item as {id: unknown}).id): number {
    let added = 0
    for (const item of items) {
        const index = list.value.findIndex(current => key(current) === key(item))
        if (index > -1) {
            list.value[index] = item
        } else {
            list.value.push(item)
            added++
        }
    }
    return added
}

/** 按键删除，返回删掉的条数 */
export function removeRecords<T>(list: Ref<T[]>, keys: readonly unknown[], key: (item: T) => unknown = item => (item as {id: unknown}).id): number {
    const set = new Set(keys)
    const before = list.value.length
    list.value = list.value.filter(item => !set.has(key(item)))
    return before - list.value.length
}
