import {afterEach, describe, expect, it, vi} from 'vitest'
import {parseActionName} from './actions'
import {availableActions, elementName, elementSelector, filterByKeyword, resolveActiveContext, setNativeAppPage, type ElementInfo} from './context'
import {findElement} from './index'
import {centerInTopWindow, performInput, setValue} from './input'

// 只测纯逻辑，断开路由、微应用、store、连接等依赖
vi.mock('@/app/router', () => ({router: {}}))
vi.mock('@/app/navigation', () => ({goForward: vi.fn()}))
vi.mock('@/api/client', () => ({post: vi.fn()}))
vi.mock('@/file/store', () => ({useFileStore: vi.fn()}))
vi.mock('@/microapp/config', () => ({isIframeType: vi.fn()}))
vi.mock('@/microapp/host', () => ({appPageConfig: vi.fn(), closeLastApp: vi.fn(), frontmostApp: vi.fn(), microAppState: {apps: []}}))
vi.mock('@/realtime/socket', () => ({onSocket: vi.fn(), sendSocket: vi.fn()}))
vi.mock('@/shell/commands', () => ({runCommand: vi.fn()}))
vi.mock('@/system/functions', () => ({useFunctionsStore: vi.fn()}))

afterEach(() => {
    document.body.innerHTML = ''
})

describe('parseActionName', () => {
    it('名字里带 ID', () => {
        expect(parseActionName('open_task_358')).toEqual({action: 'open_task', params: {task_id: 358}})
        expect(parseActionName('open_file_12')).toEqual({action: 'open_file', params: {file_id: 12}})
    })

    it('别名换成标准名，带 ID 的别名也认', () => {
        expect(parseActionName('goto_project')).toEqual({action: 'open_project', params: {}})
        expect(parseActionName('navigate_to_dialog_9')).toEqual({action: 'open_dialog', params: {dialog_id: 9}})
    })

    it('不带 ID 的操作原样返回', () => {
        expect(parseActionName('navigate_to_files')).toEqual({action: 'navigate_to_files', params: {}})
        expect(parseActionName('navigate_to_files_3')).toEqual({action: 'navigate_to_files_3', params: {}})
    })
})

describe('availableActions', () => {
    const names = (...args: Parameters<typeof availableActions>) => availableActions(...args).map(action => action.name)

    it('按页面给业务操作，有打开的应用时加关闭', () => {
        expect(names('manage-project', false, true)).toContain('open_task')
        expect(names('manage-dialog', false, true)).toContain('open_dialog')
        expect(names('manage-file', true, true).slice(0, 3)).toEqual(['close_app', 'open_folder', 'open_file'])
    })

    it('日历没启用时不列跳转日历', () => {
        expect(names('manage-dashboard', false, true)).toContain('navigate_to_calendar')
        expect(names('manage-dashboard', false, false)).not.toContain('navigate_to_calendar')
    })
})

describe('resolveActiveContext', () => {
    afterEach(() => setNativeAppPage(''))

    it('没有应用时操作主文档', () => {
        expect(resolveActiveContext('auto')).toMatchObject({scope: 'main', doc: document})
    })

    it('App 助手从应用页打开期间，主界面也不可读', () => {
        setNativeAppPage('okr')
        for (const scope of ['auto', 'main', 'app'] as const) {
            expect(resolveActiveContext(scope)).toMatchObject({scope: 'app', appName: 'okr', doc: null, reason: 'native_page'})
        }
        setNativeAppPage('')
        expect(resolveActiveContext('main').doc).toBe(document)
    })
})

describe('元素信息', () => {
    it('可访问名称优先 aria-label，其次关联 label，再次文字', () => {
        document.body.innerHTML = '<button aria-label="保存">✓</button><label for="n">名称</label><input id="n"><a>链接</a>'
        const [button, , input, link] = Array.from(document.body.children)
        expect(elementName(button!)).toBe('保存')
        expect(elementName(input!)).toBe('名称')
        expect(elementName(link!)).toBe('链接')
    })

    it('选择器转义特殊字符，生成的选择器能找回元素', () => {
        document.body.innerHTML = '<div class="list:main"><span role="menu item" data-x="1">a</span></div><i id="1a.b"></i>'
        const span = document.querySelector('span')!
        const icon = document.querySelector('i')!
        expect(document.querySelector(elementSelector(span))).toBe(span)
        expect(document.querySelector(elementSelector(icon))).toBe(icon)
    })

    it('关键词过滤：没命中时返回全部', () => {
        const list: ElementInfo[] = [
            {ref: 'e1', role: 'button', tag: 'button', selector: 'button', name: '新建任务'},
            {ref: 'e2', role: 'textbox', tag: 'input', selector: 'input', placeholder: '搜索'},
        ]
        expect(filterByKeyword(list, '搜索')).toEqual({list: [list[1]], matched: true})
        expect(filterByKeyword(list, '不存在')).toEqual({list, matched: false})
    })
})

describe('findElement', () => {
    it('ref 支持 e1 / @e1 / ref=e1，元素已移除时返回 null', () => {
        document.body.innerHTML = '<button id="b">a</button>'
        const button = document.getElementById('b')!
        const refs = new Map<string, Element>([['e1', button]])
        expect(findElement('e1', document, refs)).toBe(button)
        expect(findElement('@e1', document, refs)).toBe(button)
        expect(findElement('ref=e1', document, refs)).toBe(button)
        button.remove()
        expect(findElement('e1', document, refs)).toBeNull()
    })

    it('其他按 CSS 选择器，选择器非法时返回 null', () => {
        document.body.innerHTML = '<input name="title">'
        expect(findElement('input[name="title"]', document, new Map())).toBe(document.querySelector('input'))
        expect(findElement('[[', document, new Map())).toBeNull()
    })
})

describe('元素操作', () => {
    it('输入框写值并触发 input / change，组件外壳也能写', () => {
        document.body.innerHTML = '<div class="wrap"><input></div>'
        const input = document.querySelector('input')!
        const events: string[] = []
        input.addEventListener('input', () => events.push('input'))
        input.addEventListener('change', () => events.push('change'))
        expect(setValue(document.querySelector('.wrap')!, '你好')).toMatchObject({success: true, value: '你好'})
        expect(input.value).toBe('你好')
        expect(events).toEqual(['input', 'change'])
    })

    it('不能输入的元素报 unsupported_widget', () => {
        document.body.innerHTML = '<span>文字</span>'
        expect(() => setValue(document.querySelector('span')!, 'x')).toThrow(/^unsupported_widget:/)
    })

    it('勾选只在状态不同时点击，toggle 取反', async () => {
        document.body.innerHTML = '<label><input type="checkbox"> 同意</label>'
        const label = document.querySelector('label')!
        const box = document.querySelector('input')!
        expect(await performInput(label, 'check', undefined)).toMatchObject({checked: true})
        expect(await performInput(label, 'check', undefined)).toMatchObject({checked: true})
        await performInput(label, 'toggle', undefined)
        expect(box.checked).toBe(false)
    })

    it('原生 select 按值或文字选中', async () => {
        document.body.innerHTML = '<select><option value="1">低</option><option value="2">高</option></select>'
        const select = document.querySelector('select')!
        await performInput(select, 'select', '高')
        expect(select.value).toBe('2')
    })

    it('未知操作报 not_actionable', async () => {
        document.body.innerHTML = '<button>a</button>'
        await expect(performInput(document.querySelector('button')!, 'drag', undefined)).rejects.toThrow(/^not_actionable:/)
    })

    it('iframe 里的元素坐标加上 iframe 位置和边框', () => {
        const iframe = document.createElement('iframe')
        document.body.append(iframe)
        const inner = iframe.contentDocument!.createElement('button')
        iframe.contentDocument!.body.append(inner)
        const rect = (left: number, top: number, width: number, height: number) => () => ({left, top, width, height}) as DOMRect
        iframe.getBoundingClientRect = rect(100, 50, 400, 300)
        Object.defineProperty(iframe, 'clientLeft', {value: 2})
        Object.defineProperty(iframe, 'clientTop', {value: 3})
        inner.getBoundingClientRect = rect(10, 20, 30, 40)
        expect(centerInTopWindow(inner)).toEqual({x: 100 + 2 + 25, y: 50 + 3 + 40})
    })
})
