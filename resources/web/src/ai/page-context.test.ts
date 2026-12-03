import {beforeEach, describe, expect, it} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {calendarRangeText} from '@/calendar/viewing'
import {useFileStore, type FileItem} from '@/file/store'
import {reportViewing} from '@/report/viewing'
import {microAppState, type MicroAppInstance} from '@/microapp/host'
import {searchViewing} from '@/search/viewing'
import {closeDrawer, showDrawer} from '@/shell/drawers'
import {appPageContext, pageContextLabel, pageContextOf, pageContextPayload, pageContextType, routeContext} from './page-context'
import {setPageName} from './page-names'

const route = (name: string, params: Record<string, string> = {}) => ({name, params})

beforeEach(() => {
    setActivePinia(createPinia())
    closeDrawer()
    Object.assign(searchViewing, {modalOpen: false, modalKeyword: '', pageKeyword: ''})
    Object.assign(reportViewing, {tab: 'my', detail: null, editId: null})
    microAppState.apps = []
})

describe('routeContext', () => {
    it('文件中心：带文件 ID 为文件，否则为文件夹，根目录只有页面', () => {
        useFileStore().save([{id: 3, name: '设计稿', type: 'folder'}, {id: 8, name: '需求.docx', type: 'word'}] as FileItem[])
        const file = routeContext(route('manage-file', {folderId: '3', fileId: '8'}))!
        expect(file.entity).toEqual({type: 'file', id: 8, name: '需求.docx'})
        const folder = routeContext(route('manage-file', {folderId: '3'}))!
        expect(folder.entity).toEqual({type: 'folder', id: 3, name: '设计稿'})
        expect(pageContextType(folder)).toBe('file')
        expect(routeContext(route('manage-file'))!.entity).toBeNull()
    })

    it('项目还没拉到时保留 ID', () => {
        const context = routeContext(route('manage-project', {projectId: '5'}))!
        expect(context.entity).toEqual({type: 'project', id: 5, name: ''})
        expect(pageContextLabel(context)).toBe('项目详情页')
    })

    it('任务附件、消息文件、汇报的名称由页面登记', () => {
        setPageName('task_file:4', '附件.pdf')
        expect(routeContext(route('single-file-task', {fileId: '4'}))!.entity).toEqual({type: 'task_file', id: 4, name: '附件.pdf'})
        expect(routeContext(route('single-file-msg', {msgId: '9'}))!.entity).toEqual({type: 'message_file', id: 9, name: ''})
        setPageName('report:7', '第47周周报')
        expect(pageContextLabel(routeContext(route('single-report-detail', {reportDetailId: '7'}))!)).toBe('第47周周报')
        expect(routeContext(route('single-report-edit', {reportEditId: 'add'}))!.pageLabel).toBe('新增报告')
    })

    it('分享码打开的文件只给页面', () => {
        expect(routeContext(route('single-file', {codeOrFileId: 'abc'}))!.entity).toBeNull()
    })

    it('日历、搜索带上正在看的内容', () => {
        calendarRangeText.value = '2026.11'
        expect(pageContextPayload(routeContext(route('manage-calendar'))!)).toEqual({items: [{type: '日历页', id: '', title: '2026.11'}]})
        searchViewing.pageKeyword = '风险'
        expect(routeContext(route('manage-search'))!.title).toBe('搜索「风险」')
    })

    it('设置子页、应用中心', () => {
        expect(routeContext(route('manage-setting-theme'))!.pageLabel).toBe('主题设置')
        expect(routeContext(route('manage-application'))!.pageLabel).toBe('应用中心')
        expect(routeContext(route('manage-ui-kit'))).toBeNull()
    })
})

describe('pageContextOf', () => {
    it('打开的应用带应用 ID 和名称', () => {
        microAppState.apps = [{id: 'okr', name: 'okr-list', title: 'OKR', isOpen: true, lastOpenAt: 1} as MicroAppInstance]
        const context = pageContextOf(route('manage-dashboard'))!
        expect(pageContextPayload(context)).toEqual({items: [{type: 'app', id: 'okr', title: 'OKR'}]})
        expect(pageContextType(context)).toBe('page')
        expect(routeContext(route('single-apps', {name: 'okr-list'}))!.entity).toEqual({type: 'app', id: 'okr', name: 'OKR'})
    })

    it('App 应用页：主页面没打开记录时只给页面', () => {
        expect(appPageContext('memos:home')).toEqual({key: 'app:memos:home', pageLabel: '应用', entity: null})
    })

    it('搜索弹窗、抽屉盖在页面上时优先', () => {
        showDrawer('team')
        expect(pageContextOf(route('manage-dashboard'))!.pageLabel).toBe('团队管理')
        searchViewing.modalOpen = true
        searchViewing.modalKeyword = 'x'
        expect(pageContextOf(route('manage-dashboard'))!.key).toBe('search')
    })

    it('工作报告抽屉：编辑层、详情层、标签', () => {
        showDrawer('report')
        expect(pageContextOf(route('manage-dashboard'))!.pageLabel).toBe('我的汇报')
        reportViewing.detail = {id: 2, title: '日报'}
        expect(pageContextOf(route('manage-dashboard'))!.entity).toEqual({type: 'report', id: 2, name: '日报'})
        reportViewing.editId = 0
        expect(pageContextOf(route('manage-dashboard'))!.pageLabel).toBe('新增报告')
    })

    it('有对象时发对象，没有内容时 title 为空', () => {
        expect(pageContextPayload(routeContext(route('manage-dashboard'))!)).toEqual({items: [{type: '工作仪表盘', id: '', title: ''}]})
    })
})
