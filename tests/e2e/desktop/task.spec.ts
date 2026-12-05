/**
 * 建任务：在测试项目里点「添加任务」，输入任务描述回车提交，任务出现在看板上，结束后删掉
 */
import {expect, test} from '@playwright/test'
import {Api, uniqueName} from '../support'

test('建任务', async ({page, request}) => {
    const api = await Api.login(request)
    const projectId = await api.project()
    const name = uniqueName('E2E 任务')

    try {
        await page.goto(`/manage/project/${projectId}`)
        await page.getByRole('button', {name: '添加任务'}).click()
        const input = page.getByPlaceholder('任务描述', {exact: true})
        await input.fill(name)
        await input.press('Enter')

        await expect(input).toBeHidden()
        // 列表存量任务较多时新任务排在底部，BoardCard 按视口懒渲染，先滚到底部触发渲染
        await page.locator('main').getByText('添加任务', {exact: true}).first().scrollIntoViewIfNeeded()
        await expect(page.getByText(name, {exact: true})).toBeVisible()
    } finally {
        const {data} = await api.call<{data: {id: number, name: string}[]}>('project/task/lists', {project_id: projectId, keys: {name}})
        for (const task of data.filter(item => item.name === name)) {
            await api.call('project/task/remove', {task_id: task.id})
        }
    }
})
