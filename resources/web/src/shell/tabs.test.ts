import {describe, expect, it} from 'vitest'
import {activeTab, isTabRoute} from './tabs'

describe('isTabRoute', () => {
    it('项目列表显示底栏，项目详情不显示', () => {
        expect(isTabRoute({name: 'manage-project', params: {projectId: 'all'}})).toBe(true)
        expect(isTabRoute({name: 'manage-project', params: {projectId: '12'}})).toBe(false)
    })

    it('仪表盘、消息、应用显示，设置不显示', () => {
        expect(isTabRoute({name: 'manage-dashboard', params: {}})).toBe(true)
        expect(isTabRoute({name: 'manage-messenger', params: {dialogAction: 'contacts'}})).toBe(true)
        expect(isTabRoute({name: 'manage-application', params: {}})).toBe(true)
        expect(isTabRoute({name: 'manage-setting-theme', params: {}})).toBe(false)
    })
})

describe('activeTab', () => {
    it('日历、文件、设置算应用', () => {
        expect(activeTab({name: 'manage-calendar', params: {}})).toBe('application')
        expect(activeTab({name: 'manage-file', params: {}})).toBe('application')
        expect(activeTab({name: 'manage-setting-personal', params: {}})).toBe('application')
    })

    it('消息页区分会话和通讯录', () => {
        expect(activeTab({name: 'manage-messenger', params: {dialogAction: 'contacts'}})).toBe('contacts')
        expect(activeTab({name: 'manage-messenger', params: {}})).toBe('dialog')
    })

    it('项目详情不高亮', () => {
        expect(activeTab({name: 'manage-project', params: {projectId: '3'}})).toBe(null)
    })
})
