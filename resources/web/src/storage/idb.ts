/**
 * IndexedDB 键值存储（全站唯一的本地持久化方案）
 *
 * 沿用旧版的库 DooTask、表 common（键值直接存结构化克隆），升级后保留服务器地址、客户端 ID 等数据。
 * 各领域通过声明合并登记自己的键和值类型：
 *
 *     declare module '@/storage/idb' {
 *         interface IdbSchema {
 *             cacheServerUrl: string
 *         }
 *     }
 */

import {toRaw} from 'vue'

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface IdbSchema {}

export type IdbKey = keyof IdbSchema & string

const DB_NAME = 'DooTask'
const STORE_NAME = 'common'

let connection: Promise<IDBDatabase> | null = null

function promisify<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
}

function openDatabase(version?: number): Promise<IDBDatabase> {
    const request = indexedDB.open(DB_NAME, version)
    request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
            request.result.createObjectStore(STORE_NAME)
        }
    }
    return promisify(request).then(db => {
        // 库已存在但缺表（极少见）：升一个版本补建
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            const next = db.version + 1
            db.close()
            return openDatabase(next)
        }
        return db
    })
}

function database(): Promise<IDBDatabase> {
    if (!connection) {
        connection = openDatabase().then(db => {
            // 连接被浏览器关闭（如 iOS 切后台后）时，下次重新打开
            db.onclose = () => {
                connection = null
            }
            db.onversionchange = () => {
                db.close()
                connection = null
            }
            return db
        }, error => {
            connection = null
            throw error
        })
    }
    return connection
}

/** 提前打开 IndexedDB 连接（预加载窗口空闲时预热用），失败静默忽略 */
export function idbWarm(): void {
    void database().catch(() => {})
}

/**
 * 在一个事务里执行，事务完成后才返回
 * 连接已失效（InvalidStateError）时重连再试一次
 */
async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>, retry = true): Promise<T> {
    let tx: IDBTransaction
    try {
        tx = (await database()).transaction(STORE_NAME, mode)
    } catch (error) {
        if (retry && error instanceof DOMException && error.name === 'InvalidStateError') {
            connection = null
            return transact(mode, run, false)
        }
        throw error
    }
    const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
    })
    const result = await run(tx.objectStore(STORE_NAME))
    await done
    return result
}

export async function idbGet<K extends IdbKey>(key: K): Promise<IdbSchema[K] | undefined> {
    const value = await transact('readonly', store => promisify(store.get(key)))
    // 旧版 localforage 把 undefined 存成 null，统一当作没有值
    return value ?? undefined
}

/**
 * 去掉 Vue 响应式代理：代理对象不能结构化克隆，存进去会抛 DataCloneError
 * 数组和普通对象逐层还原，其他值（Date、Blob 等）原样存
 */
function plain<T>(value: T): T {
    const raw = toRaw(value)
    if (Array.isArray(raw)) {
        return raw.map(plain) as T
    }
    if (raw !== null && typeof raw === 'object' && Object.getPrototypeOf(raw) === Object.prototype) {
        return Object.fromEntries(Object.entries(raw).map(([name, item]) => [name, plain(item)])) as T
    }
    return raw
}

interface PendingWrite {
    timer: ReturnType<typeof setTimeout>
    settled: Promise<void>
    resolve: () => void
}

const pending = new Map<IdbKey, PendingWrite>()
const writing = new Map<IdbKey, Promise<void>>()

function clearTimerOnly(key: IdbKey): PendingWrite | undefined {
    const entry = pending.get(key)
    if (entry) {
        clearTimeout(entry.timer)
        pending.delete(key)
    }
    return entry
}

function cancelPending(key: IdbKey) {
    clearTimerOnly(key)?.resolve()
}

export function idbSet<K extends IdbKey>(key: K, value: IdbSchema[K]): Promise<void> {
    const prevPending = clearTimerOnly(key)
    let data: IdbSchema[K]
    try {
        data = plain(value)
    } catch (error) {
        prevPending?.resolve()
        throw error
    }
    const task = transact('readwrite', store => promisify(store.put(data, key)).then(() => undefined))
        .finally(() => {
            if (writing.get(key) === task) {
                writing.delete(key)
            }
            // 无条件 resolve 旧的 settled；如果期间又产生了新待写，idbWhenSaved 的 while 循环会继续等新的一轮
            prevPending?.resolve()
        })
    writing.set(key, task)
    return task
}

export function idbDelete(key: IdbKey): Promise<void> {
    cancelPending(key)
    return transact('readwrite', store => promisify(store.delete(key)).then(() => undefined))
}

/**
 * 清空，keep 里的键保留
 */
export function idbClear(keep: readonly IdbKey[] = []): Promise<void> {
    for (const key of [...pending.keys()]) {
        if (!keep.includes(key)) {
            cancelPending(key)
        }
    }
    return transact('readwrite', async store => {
        const kept = await Promise.all(keep.map(async key => [key, await promisify(store.get(key))] as const))
        await promisify(store.clear())
        await Promise.all(kept
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => promisify(store.put(value, key))))
    })
}

/**
 * 延迟写入：频繁变化的数据（如列表缓存）在 delay 毫秒内只写最后一次
 */
export function idbSaveLater<K extends IdbKey>(key: K, value: IdbSchema[K], delay = 100): void {
    const existing = clearTimerOnly(key)
    let resolve = existing?.resolve
    const settled = existing?.settled ?? new Promise<void>(r => {
        resolve = r
    })
    const timer = setTimeout(() => {
        const current = pending.get(key)
        if (current?.timer !== timer) {
            return
        }
        pending.delete(key)
        idbSet(key, value)
            .catch(error => console.warn('[idb]', key, error))
            .finally(() => {
                // 无条件 resolve 当前轮的 settled，避免写入途中新排的 idbSaveLater 导致旧 waiter 永久挂起
                resolve?.()
            })
    }, delay)
    pending.set(key, {timer, settled, resolve: resolve!})
}

/**
 * 等待指定键的延迟写入与在途事务全部完成（无待写时立即返回）
 * 用来保证增量游标 callAt 不会早于对应的业务缓存落盘
 */
export async function idbWhenSaved(key: IdbKey): Promise<void> {
    while (pending.has(key) || writing.has(key)) {
        const wait = pending.get(key)?.settled ?? writing.get(key)
        await wait?.catch(() => {})
    }
}

const CHECK_TIMEOUT = 3000

/**
 * 检查 IndexedDB 是否可用（App 回到前台时用，iOS 上连接可能已失效或事务永久挂起）
 */
export async function idbCheck(timeout = CHECK_TIMEOUT): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        const check = transact('readwrite', store => promisify(store.put(Date.now(), '__test__')))
            .then(() => true, error => {
                console.warn('[idb]', error)
                return false
            })
        const timedOut = new Promise<false>(resolve => {
            timer = setTimeout(() => {
                connection = null
                console.warn('[idb] check timeout', timeout)
                resolve(false)
            }, timeout)
        })
        return await Promise.race([check, timedOut])
    } finally {
        clearTimeout(timer)
    }
}
