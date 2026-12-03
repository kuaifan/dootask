/**
 * 基础数据：登录后、重连后、窗口回到前台时拉取（会话列表、待办、仪表盘任务等）
 * 各领域用 onBasicData 登记自己的拉取函数；同一用户同一秒内只拉一次
 * 领域模块可能在懒加载的分包里，登记时已经拉过一轮的，马上补拉这一个
 */
import {useUserStore} from '@/user/store'

type Loader = () => unknown
const loaders: Loader[] = []

let lastKey = ''
let timer: ReturnType<typeof setTimeout> | undefined

function run(loader: Loader): void {
    Promise.resolve().then(loader).catch(error => console.warn('[basic-data]', error))
}

export function onBasicData(loader: Loader): void {
    loaders.push(loader)
    if (lastKey && useUserStore().userId > 0) {
        run(loader)
    }
}

export function loadBasicData(): void {
    clearTimeout(timer)
    const {userId} = useUserStore()
    if (userId <= 0) {
        return
    }
    const key = `${userId}-${Math.floor(Date.now() / 1000)}`
    if (key === lastKey) {
        return
    }
    lastKey = key
    loaders.forEach(run)
}

/**
 * delay 毫秒后拉取（期间再次调用会重新计时）；传 -1 取消
 */
export function scheduleBasicData(delay: number): void {
    clearTimeout(timer)
    if (delay >= 0) {
        timer = setTimeout(loadBasicData, delay)
    }
}
