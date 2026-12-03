import {describe, expect, it} from 'vitest'
import {TASK_FILE_MAX_KB, taskFileProblem} from './upload'

describe('taskFileProblem', () => {
    it('白名单内、不超大小的能传（扩展名不分大小写）', () => {
        expect(taskFileProblem({name: 'a.PNG', size: 100})).toBeNull()
        expect(taskFileProblem({name: 'report.final.pdf', size: TASK_FILE_MAX_KB * 1024})).toBeNull()
    })

    it('格式不对、没有扩展名、超大小', () => {
        expect(taskFileProblem({name: 'a.exe', size: 1})).toBe('format')
        expect(taskFileProblem({name: 'README', size: 1})).toBe('format')
        expect(taskFileProblem({name: 'a.zip', size: TASK_FILE_MAX_KB * 1024 + 1})).toBe('size')
    })
})
