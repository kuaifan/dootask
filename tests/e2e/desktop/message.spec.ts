/**
 * 发消息：在测试群的输入框里输入文字回车发送，消息出现在列表里、没有失败标记，服务端也收到
 */
import {expect, test} from '@playwright/test'
import {Api, uniqueName} from '../support'

test('发消息', async ({page, request}) => {
    const api = await Api.login(request)
    const dialogId = await api.group()
    const text = uniqueName('E2E 消息')

    await page.goto(`/manage/dialog/${dialogId}`)
    const editor = page.locator('.ProseMirror[contenteditable="true"]').last()
    await editor.click()
    await editor.pressSequentially(text)
    await editor.press('Enter')

    // 会话列表的最后一条消息也会显示同样的文字
    await expect(page.getByText(text, {exact: true}).first()).toBeVisible()
    await expect(page.getByRole('button', {name: '发送失败'})).toHaveCount(0)
    await expect(editor).toHaveText('')

    await expect.poll(async () => {
        const {list} = await api.call<{list: {msg: {text?: string}}[]}>('dialog/msg/list', {dialog_id: dialogId})
        return list.some(item => item.msg.text?.includes(text))
    }).toBe(true)
})
