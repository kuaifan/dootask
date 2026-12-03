/**
 * 定位签到选点（只在 App 里）：打开地图子页面（public/tools/map，随 App 打包），在签到点附近选一个地点
 * - 地图页选中后把地点 JSON 写进共享变量 location::频道 并关闭自己；子页面 pause 时读出来
 * - 选的地点离签到点超过 radius 米时提示「不在签到范围内」并当作没选（onError 可换成自己的提示）
 * - 没选就关掉的页面不 resolve
 */
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {appModule} from '@/platform/app'
import {originUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'

export interface CheckinPoint {
    /** 签到方式（后端快捷消息配置里的 type、key） */
    type: string
    key: string
    lng: number
    lat: number
    /** 签到范围，米 */
    radius: number
}

export interface CheckinPlace {
    point: {lng: number, lat: number}
    title: string
    address?: string
    /** 离签到点的距离，米 */
    distance: number
    /** 地图截图 */
    thumb?: string
}

function parsePlace(value: string): CheckinPlace | null {
    try {
        const data = JSON.parse(value) as Partial<CheckinPlace> | null
        return data?.point ? data as CheckinPlace : null
    } catch {
        return null
    }
}

export function pickCheckinPlace(
    {type, key, lng, lat, radius}: CheckinPoint,
    onError: (message: string) => void = message => void dialog.error(message),
): Promise<CheckinPlace> {
    return new Promise(resolve => {
        const eeui = appModule('eeui')
        if (!eeui) {
            return
        }
        const title = $L('定位签到')
        const channel = Math.random().toString(36).slice(2, 8)
        const variate = `location::${channel}`
        eeui.setVariate(variate, '')
        const url = new URL(originUrl('tools/map/index.html'))
        const params: Record<string, string> = {
            title,
            label: $L('选择附近地点'),
            placeholder: $L('搜索地点'),
            noresult: $L('附近没有找到地点'),
            errtip: $L('定位失败'),
            selectclose: 'true',
            channel,
            type,
            key,
            point: `${lng},${lat}`,
            radius: String(radius),
        }
        for (const [name, value] of Object.entries(params)) {
            url.searchParams.set(name, value)
        }
        openWindow(url.href, {
            title,
            hiddenDone: true,
            onStatus: status => {
                if (status !== 'pause') {
                    return
                }
                const place = parsePlace(eeui.getVariate(variate, ''))
                if (!place) {
                    return
                }
                eeui.setVariate(variate, '')
                if (place.distance > radius) {
                    onError($L('你选择的位置「(*)」不在签到范围内', place.title))
                    return
                }
                resolve(place)
            },
        })
    })
}
