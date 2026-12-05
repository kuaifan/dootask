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

test('文件页切换板块后退与侧栏记忆', async ({page, request}) => {
    const api = await Api.login(request)
    const tag = uniqueName('e2e-dnav').replace(' ', '-')
    const nameA = `${tag}-A`
    const nameB = `${tag}-B`
    let idA = 0

    const isBoardActive = (label: string) => page.locator('div', {hasText: new RegExp(`^${label}$`)}).last()
        .evaluate(el => el.className.includes('after:bg-primary'))

    try {
        const folderA = await api.call<{id: number}>('file/add', {id: 0, pid: 0, name: nameA, type: 'folder'})
        idA = folderA.id
        const {id: idB} = await api.call<{id: number}>('file/add', {id: 0, pid: idA, name: nameB, type: 'folder'})

        await page.goto('/manage/file?board=mine')
        await expect(page).toHaveURL(/\/manage\/file\?board=mine$/)
        await page.getByPlaceholder('搜索名称', {exact: true}).fill(nameA)
        await page.getByText(nameA, {exact: true}).first().click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idA}\\?board=mine$`))
        await page.getByText(nameB, {exact: true}).first().click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idB}\\?board=mine$`))

        // 切换板块（原地替换）后浏览器后退：板块激活态与 URL 对得上
        await page.getByText('共享文件', {exact: true}).first().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=shared$/)
        await expect.poll(() => isBoardActive('共享文件')).toBe(true)

        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idA}\\?board=mine$`))
        await expect.poll(() => isBoardActive('我的文件')).toBe(true)

        // 进入子目录 B 后切走再从侧栏进文件页：回到上次的板块与文件夹
        await page.getByText(nameB, {exact: true}).first().click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idB}\\?board=mine$`))
        await expect(page.locator(`ul li[data-id="${idB}"]`)).toBeVisible()

        await page.getByText('仪表盘', {exact: true}).first().click()
        await expect(page).toHaveURL(/\/manage\/dashboard/)
        await page.getByText('文件', {exact: true}).first().click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idB}\\?board=mine$`))
        await expect.poll(() => isBoardActive('我的文件')).toBe(true)

        // 切到共享文件再离开重进：回到共享文件板块
        await page.getByText('共享文件', {exact: true}).first().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=shared$/)
        await expect.poll(() => isBoardActive('共享文件')).toBe(true)
        await page.getByText('仪表盘', {exact: true}).first().click()
        await expect(page).toHaveURL(/\/manage\/dashboard/)
        await page.getByText('文件', {exact: true}).first().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=shared$/)
        await expect.poll(() => isBoardActive('共享文件')).toBe(true)
    } finally {
        if (idA > 0) {
            await api.call('file/remove', {ids: [idA]}).catch(() => {})
        }
    }
})
