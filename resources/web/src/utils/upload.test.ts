import {describe, expect, it} from 'vitest'
import {checkFile, createLimiter} from './upload'

function file(name: string, size: number): File {
    return new File([new Uint8Array(size)], name)
}

describe('checkFile', () => {
    it('扩展名不分大小写，空数组不限', () => {
        expect(checkFile(file('a.PNG', 1), {format: ['png']})).toBe('')
        expect(checkFile(file('a.gif', 1), {format: ['png', 'jpg']})).toBe('format')
        expect(checkFile(file('README', 1), {format: ['readme']})).toBe('format')
        expect(checkFile(file('a.gif', 1))).toBe('')
    })

    it('大小单位 KB，0 不限', () => {
        expect(checkFile(file('a.txt', 1024), {maxSize: 1})).toBe('')
        expect(checkFile(file('a.txt', 1025), {maxSize: 1})).toBe('size')
        expect(checkFile(file('a.txt', 1025), {maxSize: 0})).toBe('')
    })
})

describe('createLimiter', () => {
    it('同时最多跑 limit 个，失败的不卡住队列', async () => {
        const run = createLimiter(2)
        let active = 0
        let peak = 0
        const task = (fail: boolean) => () => {
            active++
            peak = Math.max(peak, active)
            return new Promise<number>((resolve, reject) => setTimeout(() => {
                active--
                if (fail) {
                    reject(new Error('fail'))
                } else {
                    resolve(1)
                }
            }, 5))
        }
        const results = await Promise.allSettled([run(task(false)), run(task(true)), run(task(false)), run(task(false)), run(task(false))])
        expect(peak).toBe(2)
        expect(results.map(item => item.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'])
    })
})
