import {afterEach, describe, expect, it} from 'vitest'
import {dialog, dialogHtml, dialogs, removeDialog, waitOk, type InputDialog, type MessageDialog} from './dialog'
import {closeToast, toastState} from './toast'

afterEach(() => {
    dialogs.splice(0)
    for (const item of toastState.toasts) {
        closeToast(item.id)
    }
})

const last = <T>() => dialogs.at(-1) as T
const toastTexts = () => toastState.toasts.map(item => `${item.type}:${item.text}`)

describe('dialogHtml', () => {
    it('转义 HTML，保留换行（\\n / <br>）与 <b>', () => {
        expect(dialogHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
        expect(dialogHtml('a<br/>b<BR>c')).toBe('a<br>b<br>c')
        expect(dialogHtml('第一行\n第二行\r\n第三行')).toBe('第一行<br>第二行<br>第三行')
        expect(dialogHtml('<strong>x</strong> & <b>y</b>')).toBe('<b>x</b> &amp; <b>y</b>')
        expect(dialogHtml('<b onclick="x">y</b>')).toBe('&lt;b onclick="x"&gt;y</b>')
    })
})

describe('waitOk', () => {
    it('不返回值直接通过', async () => {
        await expect(waitOk(undefined)).resolves.toBeUndefined()
    })

    it('返回文字：提示错误并拒绝', async () => {
        await expect(waitOk('名称不能为空')).rejects.toThrow('名称不能为空')
        expect(toastTexts()).toEqual(['error:名称不能为空'])
    })

    it('Promise 成功时结果是文字则提示成功', async () => {
        await waitOk(Promise.resolve('已保存'))
        expect(toastTexts()).toEqual(['success:已保存'])
    })

    it('Promise 失败：文字与 Error 提示，已处理过的不提示', async () => {
        await expect(waitOk(Promise.reject('失败一'))).rejects.toBe('失败一')
        await expect(waitOk(Promise.reject(new Error('失败二')))).rejects.toThrow()
        const handled = Object.assign(new Error('网络异常'), {handled: true})
        await expect(waitOk(Promise.reject(handled))).rejects.toBe(handled)
        expect(toastTexts()).toEqual(['error:失败一', 'error:失败二'])
    })
})

describe('dialog', () => {
    it('confirm：默认文字，确定 resolve true', async () => {
        const result = dialog.confirm({content: '确定吗？'})
        const item = last<MessageDialog>()
        expect(item).toMatchObject({title: '温馨提示', okText: '确定', cancelText: '取消', okType: 'primary', open: true})
        await item.press('ok')
        expect(item.open).toBe(false)
        await expect(result).resolves.toBe(true)
    })

    it('confirm：onOk 失败时留着，取消与次要按钮 resolve false', async () => {
        let extra = 0
        const result = dialog.confirm({content: 'x', onOk: () => '不行', onExtra: () => extra++})
        const item = last<MessageDialog>()
        await expect(item.press('ok')).rejects.toThrow()
        expect(item.open).toBe(true)
        await item.press('extra')
        expect(extra).toBe(1)
        await expect(result).resolves.toBe(false)
    })

    it('confirm：带复选框时把勾选状态传给 onOk', async () => {
        let received: boolean | undefined
        const result = dialog.confirm({
            title: '卸载应用',
            content: '确定卸载吗？',
            okType: 'danger',
            checkbox: {label: '同时删除数据', tip: '不可恢复', danger: true},
            onOk: checked => {
                received = checked
            },
        })
        const item = last<MessageDialog>()
        expect(item.checkbox).toEqual({label: '同时删除数据', tip: '不可恢复', checked: false, danger: true})
        await item.press('ok', true)
        expect(received).toBe(true)
        await expect(result).resolves.toBe(true)

        let defaultReceived: boolean | undefined
        const defaultResult = dialog.confirm({
            content: '默认勾选',
            checkbox: {label: '记住选择', checked: true},
            onOk: checked => {
                defaultReceived = checked
            },
        })
        await last<MessageDialog>().press('ok')
        expect(defaultReceived).toBe(true)
        await expect(defaultResult).resolves.toBe(true)
    })

    it('提示框只有一个按钮，按什么都算确定', async () => {
        const result = dialog.warning('注意')
        const item = last<MessageDialog>()
        expect(item.type).toBe('warning')
        await item.press('cancel')
        await expect(result).resolves.toBe(true)
    })

    it('input：确定返回输入值，取消返回 null', async () => {
        const ok = dialog.input({value: 12})
        const item = last<InputDialog>()
        expect(item.value).toBe('12')
        await item.submit('新名字')
        await expect(ok).resolves.toBe('新名字')

        const cancelled = dialog.input({})
        last<InputDialog>().cancel()
        await expect(cancelled).resolves.toBeNull()
    })

    it('确认框可换图标，仍有取消按钮', () => {
        void dialog.confirm({type: 'error', content: 'x', persistent: true})
        expect(last<MessageDialog>()).toMatchObject({type: 'error', cancelable: true, persistent: true})
        void dialog.error('y')
        expect(last<MessageDialog>()).toMatchObject({type: 'error', cancelable: false, persistent: false})
    })

    it('signal 中止时关闭，结果同取消；已中止的不打开', async () => {
        const controller = new AbortController()
        const result = dialog.confirm({content: 'x', signal: controller.signal})
        const item = last<MessageDialog>()
        controller.abort()
        expect(item.open).toBe(false)
        await expect(result).resolves.toBe(false)

        const count = dialogs.length
        await expect(dialog.info({content: 'y', signal: controller.signal})).resolves.toBe(false)
        expect(dialogs).toHaveLength(count)
    })

    it('removeDialog 从列表移除', () => {
        void dialog.info('x')
        removeDialog(last<MessageDialog>().id)
        expect(dialogs).toHaveLength(0)
    })
})
