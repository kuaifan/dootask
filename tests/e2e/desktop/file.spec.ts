/**
 * 上传文件、打开文件：文件页「新建 → 上传文件」选一个文本文件，出现在列表里；点开进入文件页，结束后删掉
 */
import {expect, test} from '@playwright/test'
import {Api, uniqueName} from '../support'

test('上传并打开文件', async ({page, request}) => {
    const api = await Api.login(request)
    // 服务端存的名称不含扩展名（搜索按它匹配），列表显示带扩展名
    const name = uniqueName('e2e-upload').replace(' ', '-')
    const fullName = `${name}.txt`

    try {
        await page.goto('/manage/file')
        await page.getByRole('button', {name: '新建', exact: true}).click()
        const chooser = page.waitForEvent('filechooser')
        await page.getByRole('menuitem', {name: '上传文件', exact: true}).click()
        await (await chooser).setFiles({name: fullName, mimeType: 'text/plain', buffer: Buffer.from('DooTask E2E upload\n')})

        // 上传完成后清掉右下角的上传列表，免得点到列表里的同名行
        const clear = page.getByText('清空已完成', {exact: true})
        await expect(clear).toBeVisible({timeout: 20_000})
        await clear.click()
        // 文件多时新文件可能在可视区外，按名称搜出来再点
        await page.getByPlaceholder('搜索名称', {exact: true}).fill(name)
        const row = page.getByText(fullName, {exact: true})
        await expect(row).toHaveCount(1)
        await row.click()
        await expect(page).toHaveURL(/\/manage\/file\/\d+\/\d+/)
    } finally {
        const list = await api.call<{id: number, name: string}[]>('file/lists', {pid: 0})
        for (const file of list.filter(item => item.name === name)) {
            await api.call('file/remove', {ids: [file.id]})
        }
    }
})
