/**
 * 登录：在登录页输入帐号密码登录，进入主界面后保存登录态给其余用例用
 */
import {expect, test} from '@playwright/test'
import {AUTH_FILE, account} from './support'

test('登录', async ({page}) => {
    const {email, password} = account()
    await page.goto('/login')
    // 首次打开可能弹隐私协议
    const agree = page.getByRole('button', {name: '同意', exact: true})
    const emailInput = page.getByPlaceholder('输入您的电子邮件')
    await expect(agree.or(emailInput).first()).toBeVisible()
    if (await agree.isVisible()) {
        await agree.click()
    }
    await emailInput.fill(email)
    await page.getByPlaceholder('输入您的密码').fill(password)
    await page.getByRole('button', {name: '登录', exact: true}).click()
    await expect(page).toHaveURL(/\/manage\//, {timeout: 20_000})
    await page.context().storageState({path: AUTH_FILE, indexedDB: true})
})
