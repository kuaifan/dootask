/**
 * 仪表盘「AI 今日」状态与当日缓存
 * - 状态放在模块级并按当天日期写入 IndexedDB，启动读缓存阶段即恢复，
 *   刷新页面或从部门总览切回个人视角时与列表 / 四象限同帧渲染，不延迟、不抖动
 * - 后台静默刷新：不提前清空已展示内容，返回与当前一致时跳过赋值和写库；
 *   请求失败时若已有当天有效结果则保留，跨天失败才回落隐藏
 * - 清缓存（切账号）时自动重置并丢弃旧请求结果
 */
import {ref} from 'vue'
import {loadProactiveToday, type ProactiveToday} from '@/ai/proactive'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSet} from '@/storage/idb'
import {serverNow} from '@/system/server-time'

declare module '@/storage/idb' {
    interface IdbSchema {
        dashboardAiToday: {date: string, data: ProactiveToday}
    }
}

const HIDDEN: ProactiveToday = {state: 'hidden'}

export const aiToday = ref<ProactiveToday>(HIDDEN)

/** 当前内存中已确认内容所属日期（YYYY-MM-DD） */
let cachedDate = ''
/** 最近一次成功刷新所属小时（YYYY-MM-DD HH） */
let loadedHour = ''
/** 并发 / 切账号防串写令牌 */
let requestToken = 0
let inflight: Promise<void> | null = null
let inflightDate = ''

const today = () => serverNow().format('YYYY-MM-DD')
const currentHour = () => serverNow().format('YYYY-MM-DD HH')

function cloneToday(data: ProactiveToday): ProactiveToday {
    return {
        ...data,
        ...data.counts ? {counts: {...data.counts}} : {},
    }
}

function isSameCounts(a: ProactiveToday['counts'], b: ProactiveToday['counts']): boolean {
    if (!a && !b) {
        return true
    }
    if (!a || !b) {
        return false
    }
    return a.tasks === b.tasks
        && a.overdue === b.overdue
        && a.mentions === b.mentions
        && a.todos === b.todos
}

function isSameToday(a: ProactiveToday, b: ProactiveToday): boolean {
    return a.state === b.state
        && a.headline === b.headline
        && a.msg_id === b.msg_id
        && a.dialog_id === b.dialog_id
        && isSameCounts(a.counts, b.counts)
}

function isValidToday(value: unknown): value is ProactiveToday {
    if (!value || typeof value !== 'object') {
        return false
    }
    const state = (value as {state?: unknown}).state
    return state === 'sent' || state === 'empty' || state === 'off' || state === 'hidden'
}

/**
 * 后台刷新「AI 今日」
 * - force = false：同一小时内已拉取过则复用内存结果
 * - force = true：忽略小时节流立即重拉（如开启晨间简报、跨小时或切回仪表盘）
 */
export async function refreshAiToday(force = false): Promise<void> {
    const date = today()
    const hour = currentHour()
    if (!force && loadedHour === hour) {
        return
    }
    if (inflight && !force && inflightDate === date) {
        return inflight
    }
    const token = ++requestToken
    const task = (async () => {
        try {
            const data = await loadProactiveToday()
            if (token !== requestToken) {
                return
            }
            const resolvedDate = today()
            const resolvedHour = currentHour()
            const next = cloneToday(data)
            const changed = !isSameToday(aiToday.value, next)
            const dateChanged = cachedDate !== resolvedDate
            if (changed) {
                aiToday.value = next
            }
            cachedDate = resolvedDate
            loadedHour = resolvedHour
            if (changed || dateChanged) {
                void idbSet('dashboardAiToday', {date: resolvedDate, data: next})
            }
        } catch {
            if (token !== requestToken) {
                return
            }
            // 还没有当天有效缓存（含跨天）时回落隐藏；已有则保持原样避免闪动
            if (cachedDate !== today()) {
                aiToday.value = HIDDEN
                cachedDate = ''
            }
        }
    })()
    inflight = task
    inflightDate = date
    try {
        await task
    } finally {
        if (inflight === task) {
            inflight = null
            inflightDate = ''
        }
    }
}

onCacheRead(async () => {
    requestToken++
    inflight = null
    inflightDate = ''
    loadedHour = ''
    const saved = await idbGet('dashboardAiToday')
    const date = today()
    if (saved?.date === date && isValidToday(saved.data)) {
        aiToday.value = saved.data
        cachedDate = date
    } else {
        aiToday.value = HIDDEN
        cachedDate = ''
    }
})
