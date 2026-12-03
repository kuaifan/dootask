import {describe, expect, it} from 'vitest'
import {contentImages, sameContent} from './content'

describe('sameContent', () => {
    it('忽略图片原始尺寸', () => {
        expect(sameContent('<p><img src="a.png"></p>', '<p><img src="a.png" original-width="10" original-height="20"></p>')).toBe(true)
        expect(sameContent('<p>a</p>', '<p>b</p>')).toBe(false)
        expect(sameContent('', '')).toBe(true)
    })
})

describe('contentImages', () => {
    it('取出图片与原始尺寸', () => {
        expect(contentImages('<p><img src="a.png" original-width="10" original-height="20"><img src="b.png"><img></p>')).toEqual([
            {src: 'a.png', width: 10, height: 20},
            {src: 'b.png', width: -1, height: -1},
        ])
    })
})
