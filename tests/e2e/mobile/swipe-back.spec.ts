/**
 * 移动端页面栈：消息页点进测试群（压栈），从左边缘右滑返回消息页
 * 触摸用 CDP 发，每次调用都套硬超时（CDP 调用不受 Playwright 超时管）
 */
import {expect, test} from '@playwright/test'
import {Api, TEST_NAME, withTimeout} from '../support'

test('页面栈前进与边缘侧滑返回', async ({page, request}) => {
    const api = await Api.login(request)
    const dialogId = await api.group()
    // 发一条让测试群排到会话列表最前
    await api.call('dialog/msg/sendtext', {dialog_id: dialogId, text: 'E2E 侧滑返回'})

    await page.goto('/manage/messenger')
    await page.getByText(TEST_NAME, {exact: true}).first().click()
    await expect(page).toHaveURL(new RegExp(`/manage/dialog/${dialogId}$`))
    await expect(page.locator('.ProseMirror[contenteditable="true"]').last()).toBeVisible()
    // 压栈动画（element.animate）跑完才接受侧滑；CSS 动画（加载圈等）不算
    await page.waitForFunction(() => document.getAnimations().every(item => item.constructor !== Animation || item.playState !== 'running'))

    const cdp = await page.context().newCDPSession(page)
    const {height} = page.viewportSize()!
    const y = Math.round(height / 2)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => withTimeout(cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{x, y}],
    }))
    try {
        await touch('touchStart', 4)
        for (let x = 20; x <= 300; x += 20) {
            await touch('touchMove', x)
            await page.waitForTimeout(16)
        }
        await touch('touchEnd', 300)
    } finally {
        await cdp.detach().catch(() => {})
    }

    await expect(page).toHaveURL(/\/manage\/messenger$/)
})
