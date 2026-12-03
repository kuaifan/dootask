import {describe, expect, it} from 'vitest'
import {registerCommand, runCommand} from './commands'

describe('runCommand', () => {
    it('没登记时返回 false', () => {
        expect(runCommand('meeting.join')).toBe(false)
    })

    it('调用实现并传参；实现返回 false 表示没处理', () => {
        const opened: number[] = []
        const off = registerCommand('task.open', id => {
            opened.push(id)
        })
        expect(runCommand('task.open', 7)).toBe(true)
        expect(opened).toEqual([7])
        off()
        expect(runCommand('task.open', 8)).toBe(false)

        const offSave = registerCommand('task.save', () => false)
        expect(runCommand('task.save')).toBe(false)
        offSave()
    })

    it('撤销旧实现不影响后登记的实现', () => {
        const offOld = registerCommand('search.open', () => {})
        const offNew = registerCommand('search.open', () => true)
        offOld()
        expect(runCommand('search.open')).toBe(true)
        offNew()
    })
})
