import {describe, expect, it} from 'vitest'
import {isLocalHost} from './location'

describe('isLocalHost', () => {
    it('识别 localhost', () => {
        expect(isLocalHost('http://localhost:22223/index.html')).toBe(true)
    })

    it('其他地址和非法地址都不是', () => {
        expect(isLocalHost('https://dootask.com/manage')).toBe(false)
        expect(isLocalHost('http://127.0.0.1/')).toBe(false)
        expect(isLocalHost('not a url')).toBe(false)
    })
})
