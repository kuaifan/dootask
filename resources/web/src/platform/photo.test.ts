import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {AppLatestPhoto, AppUploadResult} from './app'

const {eeui} = vi.hoisted(() => ({
    eeui: {getLatestPhoto: vi.fn(), uploadPhoto: vi.fn(), cancelUploadPhoto: vi.fn()},
}))
vi.mock('./app', () => ({appModule: () => eeui}))

const {latestPhoto, uploadPhoto} = await import('./photo')
const {UploadError} = await import('@/utils/upload')

function photo(created: number, width = 100): AppLatestPhoto {
    return {
        status: 'success',
        thumbnail: {width, base64: 'data:image/png;base64,x'},
        original: {width, height: 80, path: '/tmp/a.jpg', name: 'a.jpg'},
        created,
    }
}

function answerLatest(result: AppLatestPhoto) {
    eeui.getLatestPhoto.mockImplementationOnce((callback: (result: AppLatestPhoto) => void) => callback(result))
}

function answerUpload(...results: AppUploadResult[]) {
    eeui.uploadPhoto.mockImplementationOnce((_params: unknown, callback: (result: AppUploadResult) => void) => results.forEach(callback))
}

const now = () => Math.floor(Date.now() / 1000)
const params = {url: 'u', data: {}, headers: {}, path: '/tmp/a.jpg', fieldName: 'files'}

beforeEach(() => vi.clearAllMocks())

describe('latestPhoto', () => {
    it('一分钟内的照片给一次，同一张不再给', async () => {
        const created = now()
        answerLatest(photo(created))
        await expect(latestPhoto()).resolves.toMatchObject({created})
        answerLatest(photo(created))
        await expect(latestPhoto()).rejects.toThrow('photo expired')
    })

    it('过期、太小的不算', async () => {
        answerLatest(photo(now() - 120))
        await expect(latestPhoto()).rejects.toThrow('photo expired')
        answerLatest(photo(now() + 1, 5))
        await expect(latestPhoto()).rejects.toThrow('no photo')
    })
})

describe('uploadPhoto', () => {
    it('先给上传 ID，成功时为接口的 data', async () => {
        const onReady = vi.fn()
        answerUpload({status: 'ready', id: 'p1'}, {status: 'success', data: {ret: 1, data: {id: 9}}})
        await expect(uploadPhoto(params, onReady)).resolves.toEqual({id: 9})
        expect(onReady).toHaveBeenCalledWith('p1')
    })

    it('接口失败为 UploadError（带接口的 msg）', async () => {
        answerUpload({status: 'success', data: {ret: 0, msg: '不允许'}})
        const error = await uploadPhoto(params).catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(UploadError)
        expect(error).toMatchObject({message: '不允许', status: 200})
    })
})
