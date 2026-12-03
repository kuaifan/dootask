/* eslint-disable local/no-hardcoded-color -- 测试用的颜色样本 */
import {describe, expect, it} from 'vitest'
import {DEFAULT_TAG_COLOR, isDarkColor, tagScheme, tagStyle} from './tag-colors'

describe('tag-colors', () => {
    it('配色方案第一个是基色，其余按亮度、色相偏移', () => {
        const scheme = tagScheme('#ff0000')
        expect(scheme).toEqual(['#ff0000', '#ff6666', '#990000', '#ff8000', '#ff0080'])
    })

    it('按序号轮流取色，没有颜色用默认绿', () => {
        expect(tagStyle(null, 0).backgroundColor).toBe(DEFAULT_TAG_COLOR)
        expect(tagStyle('#ff0000', 6).backgroundColor).toBe('#ff6666')
    })

    it('取到纯白 / 纯黑时用原色', () => {
        expect(tagStyle('#ffffff', 0).backgroundColor).toBe('#ffffff')
        expect(tagStyle('#000000', 2).backgroundColor).toBe('#000000')
        expect(tagStyle('#cccccc', 1)).toEqual({backgroundColor: '#cccccc', color: '#000000'})
    })

    it('按亮度取文字色', () => {
        expect(isDarkColor('#2b5caa')).toBe(true)
        expect(isDarkColor('#f2d86d')).toBe(false)
    })
})
