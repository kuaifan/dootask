import {beforeEach, describe, expect, it, vi} from 'vitest'

const {eeui, openWindow, variates} = vi.hoisted(() => {
    const variates = new Map<string, string>()
    return {
        variates,
        eeui: {
            getVariate: vi.fn((key: string, value: string) => variates.get(key) ?? value),
            setVariate: vi.fn((key: string, value: string) => variates.set(key, value)),
        },
        openWindow: vi.fn(),
    }
})
vi.mock('@/platform/app', () => ({appModule: () => eeui}))
vi.mock('@/app/open', () => ({openWindow}))

const {pickCheckinPlace} = await import('./map-picker')

const point = {type: 'checkin', key: 'k1', lng: 120, lat: 30, radius: 100}

/** 打开的地图页地址里的频道，及子页面状态回调 */
function opened(): [URL, (status: string) => void] {
    const [url, options] = openWindow.mock.lastCall as [string, {onStatus: (status: string) => void}]
    return [new URL(url), options.onStatus]
}

beforeEach(() => {
    vi.clearAllMocks()
    variates.clear()
})

describe('pickCheckinPlace', () => {
    it('打开地图页，关掉时读出选的地点', async () => {
        const result = pickCheckinPlace(point)
        const [url, onStatus] = opened()
        expect(url.pathname).toMatch(/\/tools\/map\/index\.html$/)
        expect(Object.fromEntries(url.searchParams)).toMatchObject({type: 'checkin', key: 'k1', point: '120,30', radius: '100', selectclose: 'true'})
        expect(openWindow.mock.lastCall?.[1]).toMatchObject({title: '定位签到', hiddenDone: true})
        const variate = `location::${url.searchParams.get('channel')}`
        onStatus('pause')
        variates.set(variate, JSON.stringify({point: {lng: 120, lat: 30}, title: '公司', distance: 50}))
        onStatus('resume')
        onStatus('pause')
        await expect(result).resolves.toMatchObject({title: '公司', distance: 50})
        expect(variates.get(variate)).toBe('')
    })

    it('超出签到范围：提示且不 resolve', async () => {
        const onError = vi.fn()
        const resolved = vi.fn()
        void pickCheckinPlace(point, onError).then(resolved)
        const [url, onStatus] = opened()
        variates.set(`location::${url.searchParams.get('channel')}`, JSON.stringify({point: {lng: 1, lat: 1}, title: '远处', distance: 500}))
        onStatus('pause')
        await Promise.resolve()
        expect(onError).toHaveBeenCalledWith('你选择的位置「远处」不在签到范围内')
        expect(resolved).not.toHaveBeenCalled()
    })
})
