import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import {goForward} from '@/app/navigation'
import {openWindow} from '@/app/open'
import {closeDialog, currentDialog, dialogModalOpen, onDialogModalRaise, openDialog, openDialogUser} from './open'
import {useDialogStore} from './store'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
}))
vi.mock('@/app/navigation', () => ({goForward: vi.fn()}))
vi.mock('@/app/open', () => ({openWindow: vi.fn()}))
const {routeName, windowState} = vi.hoisted(() => ({
    routeName: {value: 'manage-dashboard'},
    windowState: {portrait: false},
}))
vi.mock('@/app/router', () => ({router: {currentRoute: {get value() {
    return {name: routeName.value}
}}}}))
vi.mock('@/app/window-state', () => ({windowState}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))

beforeEach(() => {
    setActivePinia(createPinia())
    Object.assign(currentDialog, {id: 0, msgId: 0})
    dialogModalOpen.value = false
    windowState.portrait = false
    routeName.value = 'manage-dashboard'
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('openDialog', () => {
    it('竖屏进会话页，要定位的消息放 msg 参数', async () => {
        windowState.portrait = true
        useDialogStore().save({id: 5})
        await openDialog(5, 9)
        expect(goForward).toHaveBeenCalledWith({name: 'manage-dialog', params: {dialogId: 5}, query: {msg: 9}})
        expect(currentDialog.id).toBe(0)
    })

    it('横屏不在消息页时打开弹窗，已打开则置顶', async () => {
        useDialogStore().save([{id: 5}, {id: 6}])
        const raise = vi.fn()
        const off = onDialogModalRaise(raise)
        await openDialog(5)
        expect(dialogModalOpen.value).toBe(true)
        expect(raise).not.toHaveBeenCalled()
        await openDialog(6, 3)
        expect(raise).toHaveBeenCalledTimes(1)
        expect(currentDialog).toMatchObject({id: 6, msgId: 3})
        off()
    })

    it('横屏在消息页时只设当前会话', async () => {
        routeName.value = 'manage-messenger'
        useDialogStore().save({id: 5})
        await openDialog(5)
        expect(dialogModalOpen.value).toBe(false)
        expect(currentDialog.id).toBe(5)
    })

    it('独立页里：打开本页会话原地定位，别的会话另开窗口', async () => {
        routeName.value = 'single-dialog'
        useDialogStore().save([{id: 5}, {id: 6, name: '群'}])
        Object.assign(currentDialog, {id: 5, seq: 1})
        await openDialog(5, 9)
        expect(currentDialog).toMatchObject({id: 5, msgId: 9, seq: 2})
        expect(openWindow).not.toHaveBeenCalled()
        await openDialog(6, 3)
        expect(currentDialog.id).toBe(5)
        expect(dialogModalOpen.value).toBe(false)
        expect(vi.mocked(openWindow).mock.calls[0]?.[0]).toMatch(/\/single\/dialog\/6\?msg=3$/)
        expect(vi.mocked(openWindow).mock.calls[0]?.[1]).toMatchObject({name: 'dialog-6', title: '群'})
    })

    it('本地没有时先拉（300ms 后显示加载）', async () => {
        vi.mocked(get).mockResolvedValue({msg: '', data: {id: 7, type: 'group'}})
        await openDialog(7)
        expect(get).toHaveBeenCalledWith('dialog/one', {dialog_id: 7}, {spinner: 300})
        expect(currentDialog.id).toBe(7)
    })

    it('closeDialog：先关弹窗，两帧后清当前会话', async () => {
        useDialogStore().save({id: 5})
        await openDialog(5)
        closeDialog()
        expect(dialogModalOpen.value).toBe(false)
        expect(currentDialog.id).toBe(5)
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(currentDialog.id).toBe(0)
    })
})

describe('openDialogUser', () => {
    it('本地有单聊直接打开，没有向服务端要', async () => {
        const dialogs = useDialogStore()
        dialogs.save({id: 5, type: 'user', dialog_user: {userid: 3}})
        await openDialogUser(3)
        expect(get).not.toHaveBeenCalled()
        expect(currentDialog.id).toBe(5)

        vi.mocked(get).mockResolvedValue({msg: '', data: {id: 8, type: 'user', dialog_user: {userid: 4}}})
        await openDialogUser(4)
        expect(get).toHaveBeenCalledWith('dialog/open/user', {userid: 4}, {spinner: 600})
        expect(currentDialog.id).toBe(8)
    })
})
