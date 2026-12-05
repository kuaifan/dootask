/**
 * 窄屏任务页：项目页点任务压栈进任务页；点底部讨论栏会建好讨论并进会话页（盖在任务页上面），在会话页发一条，
 * 返回回到任务页，讨论页签里预览到这条；再点讨论栏进会话页、返回；会话页点「打开任务」是回到任务页而不是再叠一层
 * （再返回到项目页），结束后删掉任务
 */
import {expect, test} from '@playwright/test'
import {Api, uniqueName} from '../support'

test('任务页打开任务讨论', async ({page, request}) => {
    const api = await Api.login(request)
    const projectId = await api.project()
    const name = uniqueName('E2E 任务页')
    const message = uniqueName('E2E 任务讨论')
    const {id: taskId} = await api.call<{id: number}>('project/task/add', {project_id: projectId, name})
    const bar = page.getByRole('button', {name: '讨论', exact: true})
    // 页面栈里底下一页常驻渲染，可见不等于在最上面：看标题中心点上是不是它自己
    const taskOnTop = () => page.getByText('任务详情', {exact: true}).evaluate(el => {
        const {x, y, width, height} = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    })

    try {
        const loaded = page.waitForResponse(res => res.url().includes('project/task/lists') && res.url().includes(`project_id=${projectId}`))
        await page.goto(`/manage/project/${projectId}`)
        await loaded
        // 列表存量任务较多时新任务排在底部，BoardCard 按视口懒渲染，先滚到底部触发渲染
        await page.getByText('添加任务', {exact: true}).first().scrollIntoViewIfNeeded()
        await page.getByText(name, {exact: true}).first().click()
        await expect(page).toHaveURL(new RegExp(`/manage/task/${taskId}$`))
        await expect.poll(taskOnTop).toBe(true)
        await expect(page.getByText('暂无讨论', {exact: true})).toBeVisible()

        await bar.click()
        await expect(page).toHaveURL(/\/manage\/dialog\/\d+$/)
        await expect.poll(taskOnTop).toBe(false)
        const input = page.locator('.ProseMirror[contenteditable="true"]').last()
        await input.click()
        await input.fill(message)
        await input.press('Enter')
        await expect(page.getByText(message, {exact: true}).last()).toBeVisible()

        for (let round = 0; round < 2; round++) {
            await page.goBack()
            await expect(page).toHaveURL(new RegExp(`/manage/task/${taskId}$`))
            await expect.poll(taskOnTop).toBe(true)
            await expect(page.getByText(message, {exact: true}).filter({visible: true})).toHaveCount(1)
            await (round === 0 ? bar : page.getByText('在聊天中继续讨论', {exact: true})).click()
            await expect(page).toHaveURL(/\/manage\/dialog\/\d+$/)
            await expect.poll(taskOnTop).toBe(false)
        }

        await page.getByText('打开任务', {exact: true}).click()
        await expect(page).toHaveURL(new RegExp(`/manage/task/${taskId}$`))
        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`/manage/project/${projectId}$`))
    } finally {
        await api.call('project/task/remove', {task_id: taskId})
    }
})
