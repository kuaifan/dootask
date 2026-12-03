/**
 * 窗口激活 / 失活时外壳层面要做的事（激活状态见 platform/window-active.ts）
 * - 激活：重读系统深浅（在后台时系统切换了深浅不一定收到通知）、同步时区差、600ms 后拉基础数据
 * - 失活：取消还没开始的基础数据拉取
 * WebSocket 校验在 realtime.ts；各领域自己的激活处理（刷新项目、停止音频、仪表盘定时刷新）直接 watch windowActive
 */
import {watch} from 'vue'
import {windowActive} from '@/platform/window-active'
import {updateServerTimezone} from '@/system/server-time'
import {refreshSystemTheme} from '@/system/theme'
import {scheduleBasicData} from './basic-data'

const BASIC_DATA_DELAY = 600

export function setupLifecycle(): void {
    watch(windowActive, active => {
        if (!active) {
            scheduleBasicData(-1)
            return
        }
        refreshSystemTheme()
        updateServerTimezone()
        scheduleBasicData(BASIC_DATA_DELAY)
    })
}
