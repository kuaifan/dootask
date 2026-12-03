import {describe, expect, it} from 'vitest'
import {messageBadgeText} from './badge'

describe('messageBadgeText', () => {
    it('有待办时：@ 优先于未读', () => {
        expect(messageBadgeText({unread: 5, mention: 3, todo: 2})).toBe('@3·待办2')
        expect(messageBadgeText({unread: 5, mention: 0, todo: 2})).toBe('5·待办2')
        expect(messageBadgeText({unread: 0, mention: 0, todo: 2})).toBe('待办2')
    })

    it('只有 1 条待办不写数字', () => {
        expect(messageBadgeText({unread: 0, mention: 0, todo: 1})).toBe('待办')
    })

    it('没有待办', () => {
        expect(messageBadgeText({unread: 5, mention: 2, todo: 0})).toBe('5·@2')
        expect(messageBadgeText({unread: 5, mention: 0, todo: 0})).toBe('5')
        expect(messageBadgeText({unread: 0, mention: 2, todo: 0})).toBe('@2')
        expect(messageBadgeText({unread: 0, mention: 0, todo: 0})).toBe('')
    })

    it('超过 999 显示 999+', () => {
        expect(messageBadgeText({unread: 1200, mention: 1000, todo: 0})).toBe('999+·@999+')
        expect(messageBadgeText({unread: 0, mention: 0, todo: 5000})).toBe('待办999+')
    })
})
