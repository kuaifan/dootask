import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest'
import {nextTick} from 'vue'
import {windowActive} from '@/platform/window-active'
import {updateServerTimezone} from '@/system/server-time'
import {refreshSystemTheme} from '@/system/theme'
import {scheduleBasicData} from './basic-data'
import {setupLifecycle} from './lifecycle'

vi.mock('@/system/server-time', () => ({updateServerTimezone: vi.fn()}))
vi.mock('@/system/theme', () => ({refreshSystemTheme: vi.fn()}))
vi.mock('./basic-data', () => ({scheduleBasicData: vi.fn()}))

beforeAll(() => {
    windowActive.value = true
    setupLifecycle()
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('窗口激活 / 失活', () => {
    it('失活取消基础数据拉取', async () => {
        windowActive.value = false
        await nextTick()
        expect(scheduleBasicData).toHaveBeenCalledWith(-1)
        expect(refreshSystemTheme).not.toHaveBeenCalled()
    })

    it('激活：重读系统深浅、同步时区、600ms 后拉基础数据', async () => {
        windowActive.value = true
        await nextTick()
        expect(refreshSystemTheme).toHaveBeenCalled()
        expect(updateServerTimezone).toHaveBeenCalled()
        expect(scheduleBasicData).toHaveBeenCalledWith(600)
    })
})
