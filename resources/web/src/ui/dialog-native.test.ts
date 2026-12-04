import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {AppModalDialog, AppModalInput} from '@/platform/app'

const {eeui, hideKeyboard} = vi.hoisted(() => ({
    eeui: {
        modalDialog: vi.fn(),
        modalInput: vi.fn(),
        modalDone: vi.fn(),
        toast: vi.fn(),
    },
    hideKeyboard: vi.fn(),
}))
vi.mock('@/platform/app', () => ({appModule: (name: string) => name === 'eeui' ? eeui : null}))
vi.mock('@/platform/keyboard', () => ({hideKeyboard}))

const {dialog, dialogs} = await import('./dialog')
const {toast} = await import('./toast')

const flush = () => new Promise(resolve => setTimeout(resolve))

function lastDialog(): [AppModalDialog, (index: number) => void] {
    return eeui.modalDialog.mock.lastCall as [AppModalDialog, (index: number) => void]
}

beforeEach(() => {
    vi.clearAllMocks()
    dialogs.splice(0)
})

describe('App 原生弹窗', () => {
    it('确认框：按钮依次为确定（等结果）、次要、取消，正文用原文', async () => {
        const onExtra = vi.fn()
        const result = dialog.confirm({content: 'a<br>b & c', okType: 'danger', extraText: '不保存', onExtra})
        expect(hideKeyboard).toHaveBeenCalled()
        expect(dialogs).toHaveLength(0)
        const [options, callback] = lastDialog()
        expect(options.message).toBe('a<br>b & c')
        expect(options.icon).toBeUndefined()
        expect(options.buttons).toEqual([
            {text: '确定', style: 'destructive', wait: true},
            {text: '不保存', style: 'secondary'},
            {text: '取消', style: 'cancel'},
        ])
        callback(1)
        await expect(result).resolves.toBe(false)
        expect(onExtra).toHaveBeenCalled()
        expect(eeui.modalDone).not.toHaveBeenCalled()
    })

    it('确认框：确定按 onOk 的结果告诉原生关不关', async () => {
        let fail = true
        const result = dialog.confirm({content: 'x', onOk: () => fail ? Promise.reject(new Error('失败')) : Promise.resolve()})
        const [options, callback] = lastDialog()
        callback(0)
        await flush()
        expect(eeui.modalDone).toHaveBeenLastCalledWith(options.id, false)
        fail = false
        callback(0)
        await flush()
        expect(eeui.modalDone).toHaveBeenLastCalledWith(options.id, true)
        await expect(result).resolves.toBe(true)
    })

    it('提示框只有一个按钮，带图标', async () => {
        const result = dialog.error('出错了')
        const [options, callback] = lastDialog()
        expect(options.icon).toBe('error')
        expect(options.buttons).toEqual([{text: '确定', style: 'default'}])
        callback(0)
        await expect(result).resolves.toBe(true)
    })

    it('带 signal 或 checkbox 的仍用网页弹窗', () => {
        void dialog.confirm({content: 'x', signal: new AbortController().signal})
        expect(eeui.modalDialog).not.toHaveBeenCalled()
        expect(dialogs).toHaveLength(1)

        void dialog.confirm({content: 'y', checkbox: {label: '同时删除数据'}})
        expect(eeui.modalDialog).not.toHaveBeenCalled()
        expect(dialogs).toHaveLength(2)
    })

    it('输入框：确定等结果，取消回 null', async () => {
        const onOk = vi.fn()
        const result = dialog.input({title: '重命名', value: 3, numeric: true, onOk})
        const [options, callback] = eeui.modalInput.mock.lastCall as [AppModalInput, (result: {event: 'ok', value: string} | {event: 'cancel'}) => void]
        expect(options).toMatchObject({title: '重命名', value: '3', numeric: true, okStyle: 'default'})
        callback({event: 'ok', value: '5'})
        await expect(result).resolves.toBe('5')
        expect(onOk).toHaveBeenCalledWith('5')
        expect(eeui.modalDone).toHaveBeenCalledWith(options.id, true)

        const cancelled = dialog.input({})
        const [, cancel] = eeui.modalInput.mock.lastCall as [AppModalInput, (result: {event: 'cancel'}) => void]
        cancel({event: 'cancel'})
        await expect(cancelled).resolves.toBeNull()
    })

    it('轻提示交给原生，带按钮时显示 5 秒', () => {
        const onClick = vi.fn()
        toast.success('已保存')
        expect(eeui.toast).toHaveBeenLastCalledWith({message: '已保存', type: 'success', duration: 2500}, undefined)
        toast.success('已删除', {label: '撤销', onClick})
        expect(eeui.toast).toHaveBeenLastCalledWith({message: '已删除', type: 'success', duration: 5000, action: '撤销'}, onClick)
    })
})
