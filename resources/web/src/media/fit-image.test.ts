import {describe, expect, it} from 'vitest'
import {fitImage} from './fit-image'

const remote = 'http://localhost:3000/'

describe('图片显示尺寸', () => {
    it('本站 png / jpg 走裁剪，超长图按 5:1 裁', () => {
        expect(fitImage(`${remote}uploads/a_thumb.jpg`, 1000, 100, {remote})).toEqual({src: `${remote}uploads/a/crop/ratio:5,percentage:320x0`, width: 220, height: 44})
    })

    it('外站图只缩放，小图不放大', () => {
        expect(fitImage('https://b.com/a.jpg', 1000, 100, {remote})).toEqual({src: 'https://b.com/a.jpg', width: 220, height: 22})
        expect(fitImage('https://b.com/a.jpg', 100, 50, {remote})).toEqual({src: 'https://b.com/a.jpg', width: 100, height: 50})
    })

    it('文件消息只裁超长图（3:1）', () => {
        expect(fitImage(`${remote}uploads/a.jpg`, 400, 300, {ratio: 3, cropLongOnly: true, remote})).toEqual({src: `${remote}uploads/a.jpg`, width: 220, height: 165})
        expect(fitImage(`${remote}uploads/a.jpg`, 1000, 100, {ratio: 3, cropLongOnly: true, remote})).toEqual({src: `${remote}uploads/a.jpg/crop/ratio:3,percentage:320x0`, width: 220, height: 73})
    })

    it('文件缩略图按 1:1 裁成 240 宽', () => {
        expect(fitImage(`${remote}uploads/a.png`, 300, 200, {max: 80, ratio: 1, percentage: '240x0', remote}))
            .toEqual({src: `${remote}uploads/a.png/crop/ratio:1,percentage:240x0`, width: 80, height: 53})
    })
})
