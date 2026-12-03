import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {onlineText} from './online'

const now = dayjs('2026-11-15 12:00:00')
const text = (lineAt: string | null, extra = {}) => onlineText({userid: 2, line_at: lineAt, ...extra}, 1, now)

describe('onlineText', () => {
    it('在线、自己、机器人都算在线', () => {
        expect(text(null, {online: true})).toEqual({online: true, text: '在线'})
        expect(onlineText({userid: 1}, 1, now).online).toBe(true)
        expect(text(null, {bot: 1}).online).toBe(true)
    })

    it('按离线时长分档', () => {
        expect(text('2026-11-15 11:59:30').text).toBe('最后在线于刚刚')
        expect(text('2026-11-15 11:30:00').text).toBe('最后在线于30分钟前')
        expect(text('2026-11-15 09:00:00').text).toBe('最后在线于3小时前')
        expect(text('2026-11-15 01:05:00').text).toBe('最后在线于今天01:05')
        expect(text('2026-11-14 08:00:00').text).toBe('最后在线于昨天08:00')
        expect(text('2026-03-01 08:00:00').text).toBe('最后在线于2026-03-01')
        expect(text('2024-03-01 08:00:00').text).toBe('最后在线于很久以前')
        expect(text(null)).toEqual({online: false, text: '最后在线于很久以前'})
    })
})
