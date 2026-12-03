import {describe, expect, it} from 'vitest'
import {nativeWindow, normalizePreview, originalImage} from './preview'

const item = (src: string) => ({src, width: 0, height: 0})

describe('originalImage', () => {
    it('缩略图和裁剪图还原成原图', () => {
        expect(originalImage('https://x/uploads/a.jpg_thumb.jpg')).toBe('https://x/uploads/a.jpg')
        expect(originalImage('https://x/uploads/a.png/crop/ratio:5,percentage:320x0')).toBe('https://x/uploads/a.png')
    })
})

describe('normalizePreview', () => {
    it('按地址找到序号，地址按原图比较', () => {
        const result = normalizePreview('https://x/b.png_thumb.png', [item('https://x/a.png'), item('https://x/b.png_thumb.png')])
        expect(result.index).toBe(1)
        expect(result.list.map(i => i.src)).toEqual(['https://x/a.png', 'https://x/b.png'])
    })

    it('找不到或越界时落在范围内', () => {
        expect(normalizePreview('https://x/none.png', [item('a'), item('b')]).index).toBe(0)
        expect(normalizePreview(5, [item('a'), item('b')]).index).toBe(1)
        expect(normalizePreview(0, []).index).toBe(0)
    })
})

describe('nativeWindow', () => {
    const paths = Array.from({length: 100}, (_, i) => `p${i}`)

    it('不超过上限时原样返回', () => {
        expect(nativeWindow(['a', 'b'], 1)).toEqual({paths: ['a', 'b'], position: 1})
    })

    it('以当前张为中心取 50 张', () => {
        const result = nativeWindow(paths, 60)
        expect(result.paths).toHaveLength(50)
        expect(result.paths[result.position]).toBe('p60')
        expect(result.paths[0]).toBe('p36')
        expect(result.paths.at(-1)).toBe('p85')
    })

    it('靠近开头时往后多取', () => {
        const result = nativeWindow(paths, 2)
        expect(result.paths).toHaveLength(50)
        expect(result.position).toBe(2)
        expect(result.paths.at(-1)).toBe('p49')
    })
})
