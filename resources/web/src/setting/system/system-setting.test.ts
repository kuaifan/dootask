import {describe, expect, it} from 'vitest'
import {defaultAfterRemove, nextAddPermission, normalizeTab, scopePayload, toForm} from './system-setting'

describe('系统设置', () => {
    it('地址 tab：新值原样、旧值映射、认不出回到基础设置', () => {
        expect(normalizeTab('message')).toBe('message')
        expect(normalizeTab('taskPriority')).toBe('task')
        expect(normalizeTab('columnTemplate')).toBe('project')
        expect(normalizeTab('fileSetting')).toBe('file')
        expect(normalizeTab('setting')).toBe('general')
        expect(normalizeTab(undefined)).toBe('general')
        expect(normalizeTab('xxx')).toBe('general')
    })

    it('创建项目范围：所有人与其他互斥，全不勾回到所有人', () => {
        expect(nextAddPermission(['all'], ['all', 'appoint'])).toEqual(['appoint'])
        expect(nextAddPermission(['appoint'], ['appoint', 'all'])).toEqual(['all'])
        expect(nextAddPermission(['appoint'], ['appoint', 'departmentOwner'])).toEqual(['appoint', 'departmentOwner'])
        expect(nextAddPermission(['appoint'], [])).toEqual(['all'])
    })

    it('接口数据转表单：数字空值为 null，Logo 转图片列表', () => {
        const form = toForm({msg_rev_limit: '', task_user_limit: 500, archived_day: '7', login_logo: 'http://a/logo.png', project_add_userids: ['3'], reg: 'open'})
        expect(form.msg_rev_limit).toBeNull()
        expect(form.task_user_limit).toBe(500)
        expect(form.archived_day).toBe(7)
        expect(form.login_logo).toEqual([{url: 'http://a/logo.png', path: 'http://a/logo.png', thumb: 'http://a/logo.png'}])
        expect(form.project_add_userids).toEqual([3])
        expect(form.reg).toBe('open')
        expect(toForm({}).login_logo).toEqual([])
    })

    it('只取当前标签的字段：数字空值存空字符串，Logo 存路径', () => {
        const form = toForm({system_alias: 'Doo', login_logo: '', msg_rev_limit: '', reg: 'open', e2e_message: 'open'})
        form.login_logo = [{url: 'u', path: 'uploads/logo.png', thumb: 't'}]
        expect(scopePayload(form, 'general')).toEqual({system_alias: 'Doo', login_logo: 'uploads/logo.png', system_welcome: ''})
        expect(scopePayload(form, 'account')).toMatchObject({reg: 'open', e2e_message: 'open'})
        expect(scopePayload(form, 'message')).toMatchObject({msg_rev_limit: ''})
        expect(scopePayload(form, 'message')).not.toHaveProperty('reg')
        expect(scopePayload(form, 'message')).not.toHaveProperty('e2e_message')
    })

    it('删优先级后默认行的下标', () => {
        expect(defaultAfterRemove(2, 2)).toBe(0)
        expect(defaultAfterRemove(2, 0)).toBe(1)
        expect(defaultAfterRemove(1, 3)).toBe(1)
    })
})
