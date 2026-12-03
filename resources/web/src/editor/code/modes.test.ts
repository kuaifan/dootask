import {describe, expect, it} from 'vitest'
import {aceMode} from './modes'

describe('aceMode', () => {
    it('按扩展名选，大小写不敏感', () => {
        expect(aceMode('a.ts', 'ts')).toBe('typescript')
        expect(aceMode('a.PY', 'PY')).toBe('python')
        expect(aceMode('a.vue', 'vue')).toBe('html')
    })

    it('同一扩展名取先列出的模式', () => {
        expect(aceMode('a.conf', 'conf')).toBe('nginx')
        expect(aceMode('a.blade.php', 'php')).toBe('php')
    })

    it('特定文件名优先', () => {
        expect(aceMode('Dockerfile', '')).toBe('dockerfile')
        expect(aceMode('Makefile', '')).toBe('makefile')
        expect(aceMode('.bashrc', 'bashrc')).toBe('sh')
    })

    it('没有对应的用纯文本', () => {
        expect(aceMode('a.xyz', 'xyz')).toBe('text')
    })
})
