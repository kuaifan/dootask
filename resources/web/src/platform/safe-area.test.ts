import {describe, expect, it} from 'vitest'
import {toCssInsets} from './safe-area'

describe('toCssInsets', () => {
    it('按屏幕高度与窗口高度的比例换算', () => {
        // 安卓物理像素：屏幕 2400，WebView 外高 800（3 倍）
        expect(toCssInsets({top: 120, bottom: 63, height: 2400}, 800, {top: 0, bottom: 0})).toEqual({top: 40, bottom: 21})
    })

    it('返回 0 时沿用上一次的值', () => {
        expect(toCssInsets({top: 0, bottom: 34, height: 844}, 844, {top: 47, bottom: 20})).toEqual({top: 47, bottom: 34})
    })

    it('取不到比例时保持原值', () => {
        expect(toCssInsets({top: 10, bottom: 10, height: 0}, 844, {top: 47, bottom: 34})).toEqual({top: 47, bottom: 34})
    })
})
