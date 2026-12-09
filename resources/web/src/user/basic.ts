/**
 * 其他用户的基础资料（头像、昵称、在线状态等），头像、成员列表共用
 * - 按需查询：同一时刻要的用户攒成一批，每批最多 30 个调 users/basic；30 秒内查过的不再查
 * - 存 IndexedDB 的 cacheUserBasic（与旧版同一个键），首屏先显示缓存
 * - 上下线推送（line）更新在线状态
 */
import {defineStore} from 'pinia'
import {reactive} from 'vue'
import {get} from '@/api/client'
import {onCacheRead} from '@/app/cache'
import {onSocket} from '@/realtime/socket'
import {idbGet, idbSaveLater} from '@/storage/idb'

/** 用到哪个字段再登记类型 */
export interface UserBasic {
    userid: number
    nickname?: string
    userimg?: string
    email?: string
    online?: boolean
    /** 最后在线时间（服务器时间） */
    line_at?: string | null
    bot?: number | boolean
    /** 离职时间 */
    disable_at?: string | null
    /** 删除时间 */
    delete_at?: string | null
    department_name?: string
    profession?: string
    [key: string]: unknown
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheUserBasic: UserBasic[]
    }
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        line: {data: {userid: number, online: boolean}}
    }
}

const BATCH_SIZE = 30
/** 多少秒内查过的不再查 */
const FRESH_SECONDS = 30

export const useUserBasicStore = defineStore('userBasic', () => {
    const users = reactive(new Map<number, UserBasic>())
    /** 上次从接口取到的时间（秒） */
    const fetchedAt = new Map<number, number>()
    const waiting = new Set<number>()
    /** load 在等结果的：userid → 查完后的回调 */
    const loaders = new Map<number, (() => void)[]>()
    let loading = false

    function persist() {
        idbSaveLater('cacheUserBasic', [...users.values()], 600)
    }

    function save(data: UserBasic) {
        const userid = Number(data.userid)
        if (userid > 0) {
            users.set(userid, {...users.get(userid), ...data, userid})
            persist()
        }
    }

    async function flush() {
        if (loading || waiting.size === 0) {
            return
        }
        const batch = [...waiting].slice(0, BATCH_SIZE)
        batch.forEach(userid => waiting.delete(userid))
        loading = true
        try {
            const {data} = await get<UserBasic[]>('users/basic', {userid: batch}, {checkAuth: false})
            const now = Date.now() / 1000
            for (const userid of batch) {
                fetchedAt.set(userid, now)
                // 查不到的用户（已删除）也记下来，免得反复查
                save(data.find(item => Number(item.userid) === userid) ?? {userid, email: ''})
            }
        } catch (error) {
            console.warn('[user-basic]', error)
        } finally {
            for (const userid of batch) {
                loaders.get(userid)?.forEach(done => done())
                loaders.delete(userid)
            }
            loading = false
            void flush()
        }
    }

    /**
     * 要用这个用户的资料：先返回缓存（可能为空），过期或没有时排队查询
     */
    function request(userid: number): UserBasic | undefined {
        if (userid > 0 && Date.now() / 1000 - (fetchedAt.get(userid) ?? 0) > FRESH_SECONDS && !waiting.has(userid)) {
            waiting.add(userid)
            queueMicrotask(() => void flush())
        }
        return users.get(userid)
    }

    /**
     * 马上要用资料（如弹通知）：有缓存直接返回，没有时等查询结果（查不到为空）
     */
    function load(userid: number): Promise<UserBasic | undefined> {
        const cached = request(userid)
        if (cached || userid <= 0) {
            return Promise.resolve(cached)
        }
        return new Promise(resolve => {
            loaders.set(userid, [...loaders.get(userid) ?? [], () => resolve(users.get(userid))])
        })
    }

    async function restore(): Promise<void> {
        users.clear()
        fetchedAt.clear()
        for (const item of await idbGet('cacheUserBasic') ?? []) {
            users.set(Number(item.userid), item)
        }
    }

    function setOnline(userid: number, online: boolean) {
        const user = users.get(userid)
        if (user) {
            user.online = online
        }
    }

    return {users, request, load, save, restore, setOnline}
})

onCacheRead(() => useUserBasicStore().restore(), 'core')
onSocket('line', ({data}) => useUserBasicStore().setOnline(Number(data.userid), !!data.online))
