import {beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import DooAvatar from '@/ui/DooAvatar.vue'
import {useUserBasicStore} from './basic'
import {useUserStore} from './store'
import UserAvatar from './UserAvatar.vue'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
}))

function mountAvatar(props: {userid: number, size?: number, dot?: boolean}) {
    return mount(UserAvatar, {
        props,
        global: {components: {DooAvatar}},
    })
}

beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(get).mockReset()
    // 挂起 users/basic 请求，复现“资料尚未返回”的加载态
    vi.mocked(get).mockReturnValue(new Promise(() => {}))
    useUserStore().info = {userid: 1, token: 'test'}
})

describe('UserAvatar', () => {
    it('用户资料尚未加载时保留等尺寸圆形占位，加载完成后替换为头像', async () => {
        const wrapper = mountAvatar({userid: 42, size: 30})
        const placeholder = wrapper.find('span.bg-skeleton')
        expect(placeholder.exists()).toBe(true)
        expect(placeholder.attributes('style')).toContain('width: 30px')
        expect(placeholder.attributes('style')).toContain('height: 30px')
        expect(wrapper.find('em').exists()).toBe(false)

        useUserBasicStore().save({userid: 42, nickname: '张三', userimg: '', online: true})
        await nextTick()

        expect(wrapper.find('span.bg-skeleton').exists()).toBe(false)
        expect(wrapper.text()).toBe('张')
        expect(wrapper.find('em').exists()).toBe(true)
    })

    it('userid 为 0 时不渲染占位', () => {
        const wrapper = mountAvatar({userid: 0, size: 30})
        expect(wrapper.find('div').exists()).toBe(false)
    })

    it('AI 助手（userid = -1）直接显示头像且不显示状态点', () => {
        const wrapper = mountAvatar({userid: -1, size: 30})
        expect(wrapper.find('img').exists()).toBe(true)
        expect(wrapper.find('span.bg-skeleton').exists()).toBe(false)
        expect(wrapper.find('em').exists()).toBe(false)
    })
})
