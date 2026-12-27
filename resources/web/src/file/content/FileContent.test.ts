import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {enableAutoUnmount, flushPromises, shallowMount} from '@vue/test-utils'
import {ApiError, get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {dialog, type ConfirmOptions} from '@/ui/dialog'
import type {FileItem} from '../store'
import FileContent from './FileContent.vue'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))
vi.mock('@/api/feedback', () => ({alertApiError: vi.fn()}))
vi.mock('@/ui/dialog', () => ({dialog: {confirm: vi.fn()}}))
vi.mock('@/ui/toast', () => ({toast: {success: vi.fn()}}))
vi.mock('@/app/electron-shell', () => ({onWindowClose: vi.fn()}))
vi.mock('@/user/store', () => ({useUserStore: () => ({userId: 1})}))
vi.mock('../store', () => ({useFileStore: () => ({save: vi.fn()})}))
vi.mock('../FileLinkModal.vue', () => ({default: {}}))
vi.mock('./FileHistory.vue', () => ({default: {}}))
vi.mock('./FileBody.vue', () => ({default: {name: 'FileBody', props: ['modelValue']}}))

const file = {id: 7, name: '文档', type: 'document', ext: 'md'} as FileItem
const doc = (content: string) => ({type: 'md', content})
const response = (text: string, version?: number) => ({data: {content: doc(text), version_id: version}, msg: ''})

enableAutoUnmount(afterEach)
beforeEach(() => vi.resetAllMocks())

async function openEditor(initial = response('原文', 10)) {
    vi.mocked(get).mockResolvedValueOnce(initial)
    const wrapper = shallowMount(FileContent, {
        props: {file},
        global: {
            stubs: {DooButton: true, DooButtonGroup: true, DooPopover: true, DooIcon: true, DooSpin: true, DooDropdown: true},
            directives: {tooltip: {}},
        },
    })
    await flushPromises()
    const body = () => wrapper.getComponent({name: 'FileBody'})
    return {
        wrapper,
        edit(text: string) {
            body().vm.$emit('update:modelValue', doc(text))
        },
        save() {
            body().vm.$emit('save')
        },
        value: () => body().props('modelValue'),
    }
}

describe('文件保存版本', () => {
    it('冲突保留本地稿，重试不能绕过版本检查，明确重新加载后才切到新版本', async () => {
        const editor = await openEditor()
        vi.mocked(post).mockRejectedValue(new ApiError(0, '版本冲突', {code: 'version_conflict', current_version_id: 11}))
        editor.edit('本地稿')
        editor.save()
        await flushPromises()
        expect(editor.wrapper.vm.dirty).toBe(true)
        expect(editor.value()).toEqual(doc('本地稿'))
        expect(get).toHaveBeenCalledTimes(1)
        expect(dialog.confirm).toHaveBeenCalledWith(expect.objectContaining({cancelText: '保留本地'}))

        editor.save()
        await flushPromises()
        expect(post).toHaveBeenLastCalledWith('file/content/save', {id: 7, content: JSON.stringify(doc('本地稿')), base_version_id: 10})

        vi.mocked(get).mockResolvedValueOnce(response('其他人保存的版本', 12))
        const prompt = vi.mocked(dialog.confirm).mock.lastCall![0] as ConfirmOptions
        prompt.onOk?.(false)
        await flushPromises()
        expect(editor.value()).toEqual(doc('其他人保存的版本'))
        expect(editor.wrapper.vm.dirty).toBe(false)
        editor.edit('已合并')
        editor.save()
        expect(post).toHaveBeenLastCalledWith('file/content/save', expect.objectContaining({base_version_id: 12}))
    })

    it('读到缺少版本号的旧缓存时，不能无条件覆盖已有记录', async () => {
        const editor = await openEditor(response('旧缓存'))
        vi.mocked(post).mockRejectedValueOnce(new ApiError(0, '版本冲突', {code: 'version_conflict'}))
        editor.edit('基于旧缓存编辑')
        editor.save()
        await flushPromises()
        expect(post).toHaveBeenCalledWith('file/content/save', expect.objectContaining({base_version_id: 0}))
        expect(editor.wrapper.vm.dirty).toBe(true)
    })

    it('首次保存带版本 0，等待确认时防止重复提交，继续输入的内容仍待保存', async () => {
        const editor = await openEditor(response('', 0))
        const pending = Promise.withResolvers<{data: {id: number, size: number}, msg: string}>()
        vi.mocked(post).mockReturnValueOnce(pending.promise)
        editor.edit('第一版')
        editor.save()
        editor.save()
        expect(post).toHaveBeenCalledTimes(1)
        expect(post).toHaveBeenCalledWith('file/content/save', expect.objectContaining({base_version_id: 0}))
        expect(editor.wrapper.vm.dirty).toBe(true)
        editor.edit('第二版')
        pending.resolve({data: {id: 1, size: 9}, msg: ''})
        await flushPromises()
        expect(editor.wrapper.vm.dirty).toBe(true)
        vi.mocked(post).mockResolvedValueOnce({data: {id: 2, size: 9}, msg: ''})
        editor.save()
        await flushPromises()
        expect(post).toHaveBeenLastCalledWith('file/content/save', {id: 7, content: JSON.stringify(doc('第二版')), base_version_id: 1})
        expect(editor.wrapper.vm.dirty).toBe(false)
    })

    it('保存失败不重新加载，仍可用原版本重试', async () => {
        const editor = await openEditor()
        const error = new ApiError(-1001, '网络异常', {})
        vi.mocked(post).mockRejectedValueOnce(error)
        editor.edit('待保存')
        editor.save()
        await flushPromises()
        expect(alertApiError).toHaveBeenCalledWith(error)
        expect(get).toHaveBeenCalledTimes(1)
        expect(editor.wrapper.vm.dirty).toBe(true)
        expect(editor.value()).toEqual(doc('待保存'))
        vi.mocked(post).mockResolvedValueOnce({data: {id: 11, size: 9}, msg: ''})
        editor.save()
        await flushPromises()
        expect(post).toHaveBeenLastCalledWith('file/content/save', expect.objectContaining({base_version_id: 10}))
        expect(editor.wrapper.vm.dirty).toBe(false)
    })

    it('切换文件后忽略上一份文件迟到的保存结果', async () => {
        const editor = await openEditor()
        const pending = Promise.withResolvers<{data: {id: number, size: number}, msg: string}>()
        vi.mocked(post).mockReturnValueOnce(pending.promise)
        editor.edit('旧文件')
        editor.save()
        vi.mocked(get).mockResolvedValueOnce(response('新文件', 20))
        await editor.wrapper.setProps({file: {...file, id: 8}})
        await flushPromises()
        pending.resolve({data: {id: 21, size: 9}, msg: ''})
        await flushPromises()
        expect(editor.wrapper.vm.dirty).toBe(false)
        editor.edit('新文件修改')
        vi.mocked(post).mockResolvedValueOnce({data: {id: 22, size: 9}, msg: ''})
        editor.save()
        expect(post).toHaveBeenLastCalledWith('file/content/save', expect.objectContaining({id: 8, base_version_id: 20}))
    })

    it('重新加载期间再次编辑，迟到的响应不能替换稿件或推进基准版本', async () => {
        const editor = await openEditor()
        const conflict = new ApiError(0, '版本冲突', {code: 'version_conflict', current_version_id: 11})
        vi.mocked(post).mockRejectedValue(conflict)
        editor.edit('原稿')
        editor.save()
        await flushPromises()
        vi.mocked(get).mockResolvedValueOnce(response('远程内容', 11))
        const prompt = vi.mocked(dialog.confirm).mock.lastCall![0] as ConfirmOptions
        prompt.onOk?.(false)
        editor.edit('继续输入')
        await flushPromises()
        expect(editor.value()).toEqual(doc('继续输入'))
        expect(editor.wrapper.vm.dirty).toBe(true)
        editor.save()
        expect(post).toHaveBeenLastCalledWith('file/content/save', expect.objectContaining({base_version_id: 10}))
    })
})
