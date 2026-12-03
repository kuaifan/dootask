import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {barBox, DAY_MS, dateCells, dragTime, locateOffset, monthCells, taskTimeRange, timeChanged, zoomOffset} from './gantt'

const origin = dayjs('2026-01-30 00:00:00')
const originMs = origin.valueOf()

describe('taskTimeRange', () => {
    it('有起止时间时原样', () => {
        const range = taskTimeRange({start_at: '2026-01-01 09:00', end_at: '2026-01-02 18:00'})
        expect(range).toEqual({start: dayjs('2026-01-01 09:00').valueOf(), end: dayjs('2026-01-02 18:00').valueOf()})
    })

    it('没有时间时从创建当天 0 点到当天结束', () => {
        const range = taskTimeRange({created_at: '2026-01-05 15:20:00'})
        expect(range.start).toBe(dayjs('2026-01-05').valueOf())
        expect(range.end).toBe(dayjs('2026-01-05').endOf('day').valueOf())
    })
})

describe('timeChanged', () => {
    it('超过 1 秒才算改了', () => {
        expect(timeChanged({start: 0, end: 1000}, {start: 500, end: 1500})).toBe(false)
        expect(timeChanged({start: 0, end: 1000}, {start: 0, end: 2001})).toBe(true)
    })
})

describe('dateCells', () => {
    it('offset 为 0 时今天在最左边', () => {
        const cells = dateCells(origin, 0, 100, 250)
        expect(cells.map(({day, left}) => [day, left])).toEqual([[30, 0], [31, 100], [1, 200]])
    })

    it('平移半天时第一格露出一半', () => {
        const cells = dateCells(origin, 150, 100, 200)
        expect(cells[0]).toMatchObject({day: 31, left: -50})
        expect(cells).toHaveLength(3)
    })
})

describe('monthCells', () => {
    it('第一个月从视图左边缘开始，宽度到月底', () => {
        const cells = monthCells(origin, 0, 100, 500)
        expect(cells.map(({label, left, width}) => [label, left, width])).toEqual([['2026-01', 0, 200], ['2026-02', 200, 2800]])
    })
})

describe('barBox', () => {
    it('按天换算位置和宽度', () => {
        const box = barBox({start: originMs + DAY_MS, end: originMs + DAY_MS * 3}, originMs, 0, 100, 1000)
        expect(box).toEqual({left: 100, width: 200, paddingLeft: 0, paddingRight: 0})
    })

    it('左端在视图外时往里缩进', () => {
        const box = barBox({start: originMs - DAY_MS, end: originMs + DAY_MS}, originMs, 0, 100, 1000)
        expect(box.left).toBe(-100)
        expect(box.paddingLeft).toBe(100)
    })

    it('离视图太远时夹到附近', () => {
        const box = barBox({start: originMs + DAY_MS * 100, end: originMs + DAY_MS * 101}, originMs, 0, 100, 1000)
        expect(box.left).toBe(1200)
    })
})

describe('dragTime', () => {
    const time = {start: originMs, end: originMs + DAY_MS}

    it('整条拖动起止一起移', () => {
        expect(dragTime(time, 'move', 50, 100)).toEqual({start: originMs + DAY_MS / 2, end: originMs + DAY_MS * 1.5})
    })

    it('拖两端只改一端，开始不能晚于结束', () => {
        expect(dragTime(time, 'start', 50, 100)).toEqual({start: originMs + DAY_MS / 2, end: originMs + DAY_MS})
        expect(dragTime(time, 'end', -100, 100)).toBeNull()
    })
})

describe('缩放与定位', () => {
    it('缩放后 x 处对应的时间不变', () => {
        const offset = zoomOffset(100, 300, 100, 200)
        expect((offset + 300) / 200).toBe((100 + 300) / 100)
    })

    it('定位后开始处离左边一天', () => {
        expect(locateOffset(originMs + DAY_MS * 5, originMs, 100)).toBe(400)
    })
})
