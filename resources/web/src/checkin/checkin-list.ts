/**
 * 拉签到记录 users/checkin/list：ym 那个月，before 1 表示连同上个月（月历首行会露出上月几天）
 */
import {get} from '@/api/client'
import type {CheckinDay} from './rules'

export async function loadCheckinList(ym: string): Promise<CheckinDay[]> {
    const {data} = await get<CheckinDay[]>('users/checkin/list', {ym, before: 1})
    return Array.isArray(data) ? data : []
}
