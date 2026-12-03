import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope, type EffectScope} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {get, post} from '@/api/client'
import {appSend} from '@/platform/app'
import {canNotify, onNotificationClick, onNotificationReply, showNotification, type SystemNotification} from '@/platform/notification'
import {windowActive} from '@/platform/window-active'
import {runCommand} from '@/shell/commands'
import {notice} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {useMessageStore} from './messages'
import {notifyMessage, useMessageNotify, type PushedMessage} from './notify'
import {useDialogStore} from './store'
import {useViewingDialog} from './viewing'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))
vi.mock('@/platform/notification', () => ({
    canNotify: vi.fn(),
    showNotification: vi.fn(),
    requestNotifyPermission: vi.fn(),
    onNotificationClick: vi.fn(() => () => {}),
    onNotificationReply: vi.fn(() => () => {}),
}))
vi.mock('@/platform/app', async original => ({
    ...await original<typeof import('@/platform/app')>(),
    appSend: vi.fn(),
}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))
vi.mock('@/shell/commands', () => ({runCommand: vi.fn()}))
vi.mock('@/ui/toast', () => ({notice: {message: vi.fn()}}))

const DIALOG_NAMES: Record<number, string> = {10: '研发群', 20: '张三'}

function message(partial: Partial<PushedMessage> = {}): PushedMessage {
    return {id: 1, dialog_id: 10, dialog_type: 'group', userid: 2, type: 'text', msg: {text: '你好'}, ...partial}
}

let scope: EffectScope

beforeEach(() => {
    setActivePinia(createPinia())
    const user = useUserStore()
    user.info = {...user.info, userid: 1, token: 't'}
    vi.spyOn(useUserBasicStore(), 'load').mockImplementation(async userid => ({userid, nickname: `用户${userid}`, userimg: `https://x/${userid}.png`}))
    vi.mocked(get).mockImplementation(async (_path, data) => ({data: {name: DIALOG_NAMES[Number(data?.dialog_id)]}, msg: ''}) as never)
    vi.mocked(canNotify).mockReturnValue(true)
    windowActive.value = true
    scope = effectScope()
    scope.run(() => useMessageNotify())
})

afterEach(() => {
    scope.stop()
    vi.clearAllMocks()
})

const settle = () => new Promise(resolve => setTimeout(resolve))

describe('notifyMessage', () => {
    it('静默消息、自己发的不通知', async () => {
        notifyMessage(message(), true)
        notifyMessage(message({userid: 1}), false)
        await settle()
        expect(showNotification).not.toHaveBeenCalled()
    })

    it('窗口激活且正在看这个会话不通知，窗口失活时照常通知', async () => {
        const viewing = effectScope()
        viewing.run(() => useViewingDialog(10))
        notifyMessage(message(), false)
        await settle()
        expect(showNotification).not.toHaveBeenCalled()

        windowActive.value = false
        notifyMessage(message(), false)
        await settle()
        expect(showNotification).toHaveBeenCalledTimes(1)
        viewing.stop()
    })

    it('系统通知：标题为会话名，群聊内容前加发送人，带回复框', async () => {
        notifyMessage(message(), false)
        await settle()
        expect(showNotification).toHaveBeenCalledWith({
            title: '研发群',
            body: '用户2: 你好',
            icon: 'https://x/2.png',
            tag: 'dialog',
            data: {dialog_id: 10},
            replyPlaceholder: '回复消息',
        })
    })

    it('单聊不加发送人；连着来几条只通知最后一条', async () => {
        notifyMessage(message({id: 1, dialog_id: 20, dialog_type: 'user'}), false)
        notifyMessage(message({id: 2, dialog_id: 20, dialog_type: 'user', msg: {text: '在吗'}}), false)
        await settle()
        expect(showNotification).toHaveBeenCalledTimes(1)
        expect(vi.mocked(showNotification).mock.calls[0]![0]).toMatchObject({title: '张三', body: '在吗'})
    })

    it('AI 助手：用消息里的昵称（没有时为 AI 助手）和默认头像', async () => {
        notifyMessage(message({userid: -1, msg: {text: '好的', nickname: '小助手'}}), false)
        await settle()
        expect(vi.mocked(showNotification).mock.calls[0]![0]).toMatchObject({
            body: '小助手: 好的',
            icon: 'http://localhost:3000/images/avatar/default_assistant.png',
        })
        notifyMessage(message({id: 2, userid: -1}), false)
        await settle()
        expect(vi.mocked(showNotification).mock.calls[1]![0].body).toBe('AI 助手: 你好')
    })

    it('不能弹系统通知时弹消息横幅并振动，点击打开会话', async () => {
        vi.mocked(canNotify).mockReturnValue(false)
        notifyMessage(message(), false)
        await settle()
        expect(showNotification).not.toHaveBeenCalled()
        expect(appSend).toHaveBeenCalledWith('setVibrate')
        const options = vi.mocked(notice.message).mock.calls[0]![0]
        expect(options).toMatchObject({title: '研发群', desc: '用户2: 你好'})
        options.onClick()
        expect(runCommand).toHaveBeenCalledWith('dialog.open', 10)
    })

    it('取会话名失败不通知；主框架卸载后不再通知', async () => {
        vi.mocked(get).mockRejectedValueOnce(new Error('x'))
        notifyMessage(message(), false)
        await settle()
        scope.stop()
        notifyMessage(message({id: 2}), false)
        await settle()
        expect(showNotification).not.toHaveBeenCalled()
    })
})

describe('useMessageNotify', () => {
    const notification = (tag: string): SystemNotification => ({title: '', body: '', icon: '', tag, data: {dialog_id: 10}})

    it('点击会话通知打开会话，别的 tag 不管', () => {
        const click = vi.mocked(onNotificationClick).mock.calls[0]![0]
        click(notification('other'))
        expect(runCommand).not.toHaveBeenCalled()
        click(notification('dialog'))
        expect(runCommand).toHaveBeenCalledWith('dialog.open', 10)
    })

    it('在通知里回复：发送文本消息并存到本地，空内容不发', async () => {
        const sent = {id: 99, dialog_id: 10, userid: 1, type: 'text', msg: {text: '收到'}, created_at: '2026-11-16 10:00:00'}
        vi.mocked(post).mockResolvedValue({data: sent, msg: ''})
        useDialogStore().save({id: 10, type: 'group'})
        const reply = vi.mocked(onNotificationReply).mock.calls[0]![0]
        reply(notification('dialog'), '')
        expect(post).not.toHaveBeenCalled()
        reply(notification('dialog'), '收到')
        expect(post).toHaveBeenCalledWith('dialog/msg/sendtext', {dialog_id: 10, text: '收到'})
        await vi.waitFor(() => expect(useMessageStore().find(99)).toBeTruthy())
        expect(useDialogStore().find(10)?.last_msg?.id).toBe(99)
    })
})
