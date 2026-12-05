/**
 * 移动端文件页导航调整验收（5 条）：
 * 1. 文件 → A → B → C，点面包屑 A：向右滑出退回 A；再侧滑回根目录，不回 B / C
 * 2. 点面包屑根目录：从深层一次退回根目录，再侧滑回应用页
 * 3. 全局搜索定位到深层文件夹后点面包屑上级：按返回动画原地换页，返回离开文件页回到搜索页，再返回回搜索前页面
 * 4. 深层文件夹切换「共享 / 协作」：直接到板块根目录且无多余动画，再返回直接离开文件页
 * 5. 打开文件（移动端单独一层）后侧滑返回：回到所在文件夹
 */
import {expect, test, type Page} from '@playwright/test'
import {Api, withTimeout} from '../support'

type SlideDir = 'push' | 'pop'
type AnimWindow = Window & {__slideAnims?: SlideDir[]}

async function installAnimRecorder(page: Page) {
    await page.addInitScript(() => {
        const win = window as AnimWindow
        win.__slideAnims = []
        const original = Element.prototype.animate
        Element.prototype.animate = function (keyframes, options) {
            if (Array.isArray(keyframes) && keyframes.length >= 2) {
                const first = keyframes[0] as Keyframe
                const last = keyframes[keyframes.length - 1] as Keyframe
                if (first.transform === 'translateX(100%)' && last.transform === 'translateX(0%)') {
                    win.__slideAnims?.push('push')
                } else if (first.transform === 'translateX(0%)' && last.transform === 'translateX(100%)') {
                    win.__slideAnims?.push('pop')
                }
            }
            return original.call(this, keyframes, options)
        }
    })
}

async function waitAnimations(page: Page) {
    await page.waitForFunction(() => document.getAnimations().every(item => item.constructor !== Animation || item.playState !== 'running'))
}

async function takeAnims(page: Page): Promise<SlideDir[]> {
    return page.evaluate(() => {
        const win = window as AnimWindow
        const list = win.__slideAnims ?? []
        win.__slideAnims = []
        return list
    })
}

async function swipeBack(page: Page) {
    await waitAnimations(page)
    const cdp = await page.context().newCDPSession(page)
    const {height} = page.viewportSize()!
    const y = Math.round(height / 2)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => withTimeout(cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{x, y}],
    }))
    try {
        await touch('touchStart', 4)
        for (let x = 20; x <= 320; x += 25) {
            await touch('touchMove', x)
            await page.waitForTimeout(16)
        }
        await touch('touchEnd', 320)
    } finally {
        await cdp.detach().catch(() => {})
    }
    await waitAnimations(page)
}

async function openFileRootFromApp(page: Page) {
    await page.goto('/manage/application')
    await expect(page).toHaveURL(/\/manage\/application/)
    await page.getByText('文件', {exact: true}).first().click()
    await expect(page).toHaveURL(/\/manage\/file(\?|$)/)
    await waitAnimations(page)
    if (!page.url().includes('board=mine')) {
        await page.getByText('我的文件', {exact: true}).last().click()
        await expect(page).toHaveURL(/board=mine/)
    }
    if (/\/manage\/file\/\d+/.test(page.url())) {
        await page.locator('ul li[data-id="0"]').last().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=mine$/)
        await waitAnimations(page)
    }
    await takeAnims(page)
}

async function enterFolder(page: Page, name: string, folderId: number) {
    const input = page.locator('input[placeholder="搜索名称"]').last()
    await input.fill(name)
    const item = page.getByText(name, {exact: true}).last()
    await expect(item).toBeVisible()
    await item.click()
    await expect(page).toHaveURL(new RegExp(`/manage/file/${folderId}\\?board=mine$`))
    await waitAnimations(page)
}

test('移动端文件页导航（面包屑、全局搜索定位、切换板块、独立文件层）', async ({page, request}) => {
    // 5 段连续导航流程较长，放宽单用例超时
    test.setTimeout(120_000)

    const api = await Api.login(request)
    // 纯字母数字，避免连字符影响全文检索分词
    const suffix = Date.now().toString(36)
    const nameA = `e2eNavA${suffix}`
    const nameB = `e2eNavB${suffix}`
    const nameC = `e2eNavC${suffix}`
    const nameDoc = `e2eNavDoc${suffix}`
    let idA = 0

    await installAnimRecorder(page)

    try {
        const folderA = await api.call<{id: number}>('file/add', {id: 0, pid: 0, name: nameA, type: 'folder'})
        idA = folderA.id
        const {id: idB} = await api.call<{id: number}>('file/add', {id: 0, pid: idA, name: nameB, type: 'folder'})
        const {id: idC} = await api.call<{id: number}>('file/add', {id: 0, pid: idB, name: nameC, type: 'folder'})
        const {id: idDoc} = await api.call<{id: number}>('file/add', {id: 0, pid: idC, name: nameDoc, type: 'document'})

        // 1. 文件 → A → B → C，点面包屑 A：向右滑出退回 A；再侧滑回根目录，不回 B / C
        await openFileRootFromApp(page)
        await enterFolder(page, nameA, idA)
        await enterFolder(page, nameB, idB)
        await enterFolder(page, nameC, idC)
        await takeAnims(page)

        await page.locator(`ul li[data-id="${idA}"]`).last().click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idA}\\?board=mine$`))
        await waitAnimations(page)
        expect(await takeAnims(page)).toContain('pop')

        await swipeBack(page)
        await expect(page).toHaveURL(/\/manage\/file\?board=mine$/)

        // 2. 点面包屑根目录：从深层一次退回根目录，再侧滑回到应用页
        await openFileRootFromApp(page)
        await enterFolder(page, nameA, idA)
        await enterFolder(page, nameB, idB)
        await enterFolder(page, nameC, idC)
        await takeAnims(page)

        await page.locator('ul li[data-id="0"]').last().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=mine$/)
        await waitAnimations(page)
        expect(await takeAnims(page)).toContain('pop')

        await swipeBack(page)
        await expect(page).toHaveURL(/\/manage\/application$/)

        // 3. 全局搜索定位到深层文件夹 C 后点面包屑上级 B：按返回动画原地换页，返回离开文件页回到搜索页，再返回回仪表盘
        await page.goto('/manage/dashboard')
        await expect(page).toHaveURL(/\/manage\/dashboard/)
        const searchBtn = page.locator('div.bg-dashboard-fill:has(svg.lucide-search)').first()
        await expect(searchBtn).toBeVisible()
        await searchBtn.click()
        await expect(page).toHaveURL(/\/manage\/search/)
        await waitAnimations(page)

        const searchInput = page.locator('input[type="search"]').filter({visible: true}).first()
        await expect(searchInput).toBeVisible()
        const fileResult = page.locator('ul li.cursor-pointer', {hasText: nameDoc}).filter({visible: true}).first()
        // 全文搜索索引异步同步，若首次检索尚未入库则清空重搜
        await expect.poll(async () => {
            if (await fileResult.isVisible()) {
                return true
            }
            await searchInput.fill('')
            await searchInput.fill(nameDoc)
            await page.waitForTimeout(800)
            return fileResult.isVisible()
        }, {timeout: 20_000, intervals: [500, 1000, 1500]}).toBe(true)
        await fileResult.click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idC}(\\?board=mine)?$`))
        await waitAnimations(page)

        const crumbB = page.locator(`ul li[data-id="${idB}"]`).last()
        await expect(crumbB).toBeVisible()
        await takeAnims(page)

        await crumbB.click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idB}\\?board=mine$`))
        await waitAnimations(page)
        expect(await takeAnims(page)).toContain('pop')

        await swipeBack(page)
        await expect(page).toHaveURL(/\/manage\/search/)
        await swipeBack(page)
        await expect(page).toHaveURL(/\/manage\/dashboard/)

        // 4. 深层文件夹切换「共享 / 协作」：直接到根目录且无多余动画，再返回直接回到应用页
        await openFileRootFromApp(page)
        await enterFolder(page, nameA, idA)
        await enterFolder(page, nameB, idB)
        await enterFolder(page, nameC, idC)
        await takeAnims(page)

        await page.getByText('共享文件', {exact: true}).last().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=shared$/)
        await waitAnimations(page)
        expect(await takeAnims(page)).toEqual([])

        await page.getByText('协作文件', {exact: true}).last().click()
        await expect(page).toHaveURL(/\/manage\/file\?board=collaboration$/)
        await expect(page.getByText('全部协作文件', {exact: true})).toBeVisible()
        await waitAnimations(page)
        expect(await takeAnims(page)).toEqual([])

        await swipeBack(page)
        await expect(page).toHaveURL(/\/manage\/application$/)

        // 5. 打开文件（移动端单独一层）后侧滑返回：回到所在文件夹 C
        await openFileRootFromApp(page)
        await enterFolder(page, nameA, idA)
        await enterFolder(page, nameB, idB)
        await enterFolder(page, nameC, idC)
        await takeAnims(page)

        const docItem = page.getByText(nameDoc, {exact: false}).last()
        await expect(docItem).toBeVisible()
        await docItem.click()
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idC}/${idDoc}(\\?board=mine)?$`))
        await expect(page.getByText('编辑', {exact: true}).last()).toBeVisible()
        await expect.poll(async () => (await takeAnims(page)).includes('push')).toBe(true)
        await waitAnimations(page)

        await swipeBack(page)
        await expect(page).toHaveURL(new RegExp(`/manage/file/${idC}\\?board=mine$`))
    } finally {
        if (idA > 0) {
            await api.call('file/remove', {ids: [idA]}).catch(() => {})
        }
    }
})
