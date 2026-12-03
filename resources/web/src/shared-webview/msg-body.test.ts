import {beforeEach, describe, expect, it} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import type {DialogMessage} from '@/dialog/types'
import {msgContent} from './msg-body'

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('msgContent', () => {
    it('模板消息不在消息列表里也能转成块结构', () => {
        const message = {id: 1, dialog_id: 1, userid: 2, type: 'template', msg: {type: 'unknown_template'}} as DialogMessage
        expect(msgContent(message, 1).body).toEqual({kind: 'template', blocks: [{t: 'p', runs: [{text: '未知的消息'}]}]})
    })
})
