import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {nextTick} from 'vue'
import type {MicroAppMenu} from '@/microapp/menus'
import {useMicroAppStore} from '@/microapp/store'
import {runCommand} from '@/shell/commands'
import DooInput from '@/ui/DooInput.vue'
import ApplicationPage from './ApplicationPage.vue'
import {useAppSortStore} from './sorts'

vi.mock('@/app/title', () => ({
    usePageTitle: vi.fn(),
}))
vi.mock('@/shell/commands', () => ({
    runCommand: vi.fn(),
}))
vi.mock('@/ui/sortable', () => ({
    useSortable: () => () => {},
}))
vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn().mockResolvedValue({msg: 'ok', data: {}}),
}))

function microMenu(id: string, label: string): MicroAppMenu {
    return {
        id,
        key: 'home',
        name: `${id}:home`,
        label,
        icon: '',
        url: `apps/${id}/`,
        location: 'application',
        presentation: 'page',
        chrome: 'immersive',
        popout: true,
        external: false,
        badge_clear_on_open: true,
        custom: false,
        origins: [],
        categories: [],
    }
}

describe('ApplicationPage 搜索键盘导航', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.mocked(runCommand).mockReset()
        const sortStore = useAppSortStore()
        vi.spyOn(sortStore, 'load').mockResolvedValue()
        const microApps = useMicroAppStore()
        microApps.menus = [
            microMenu('test-a', '测试甲'),
            microMenu('test-b', '测试乙'),
            microMenu('test-c', '测试丙'),
            microMenu('other', '无关应用'),
        ]
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('支持默认首项高亮、↑/↓ 循环切换并滚入可视区、Enter 打开当前高亮卡、Esc 清空搜索', async () => {
        const scrollIntoView = vi.fn()
        Element.prototype.scrollIntoView = scrollIntoView

        const wrapper = mount(ApplicationPage, {
            global: {
                components: {DooInput},
                stubs: {
                    DooIcon: true,
                    DooButton: true,
                    DooDropdown: {template: '<div><slot /></div>'},
                    DooBadge: true,
                    DooDrawer: true,
                    DooModal: true,
                    EmptyIcon: true,
                    CustomMenuModal: true,
                    UserSelectModal: true,
                    LargeHeader: true,
                },
            },
        })

        // 未输入关键词时没有高亮卡片
        expect(wrapper.find('[data-app-active]').exists()).toBe(false)

        const input = wrapper.find('input[type="search"]')
        await input.setValue('测试')
        await nextTick()

        const activeText = () => wrapper.find('[data-app-active]').text()
        expect(activeText()).toContain('测试甲')
        expect(wrapper.find('[data-app-active]').classes()).toContain('ring-primary')

        // ArrowDown 顺序切换并循环回首项
        await input.trigger('keydown', {key: 'ArrowDown'})
        await nextTick()
        expect(activeText()).toContain('测试乙')
        expect(scrollIntoView).toHaveBeenCalledWith({block: 'nearest'})

        await input.trigger('keydown', {key: 'ArrowDown'})
        await nextTick()
        expect(activeText()).toContain('测试丙')

        await input.trigger('keydown', {key: 'ArrowDown'})
        await nextTick()
        expect(activeText()).toContain('测试甲')

        // ArrowUp 循环跳到末项，Enter 打开当前高亮卡片
        await input.trigger('keydown', {key: 'ArrowUp'})
        await nextTick()
        expect(activeText()).toContain('测试丙')

        await input.trigger('keydown', {key: 'Enter'})
        expect(runCommand).toHaveBeenCalledWith('microapp.open', {id: 'test-c', key: 'home', newWindow: false})

        // 搜索词变化时重置高亮到首项
        await input.setValue('测试乙')
        await nextTick()
        expect(activeText()).toContain('测试乙')

        // Esc 清空搜索并取消高亮
        await input.trigger('keydown', {key: 'Escape'})
        await nextTick()
        expect((input.element as HTMLInputElement).value).toBe('')
        expect(wrapper.find('[data-app-active]').exists()).toBe(false)

        wrapper.unmount()
    })
})
