/**
 * App 相册：最近一张照片、原生上传本地照片；不在 App 里时取不到（reject）
 * - latestPhoto：1 分钟内拍的 / 存的才算，同一张只给一次（发过或看过就不再推荐），10 秒拿不到算失败
 * - uploadPhoto：照片由原生直接传到接口（网页拿不到原图文件）；onReady 拿到上传 ID（用来取消），30 秒没结果算失败；
 *   接口返回失败时 reject UploadError（status 200，message 为接口的 msg），和网页上传一致
 */
import {UploadError} from '@/utils/upload'
import {appModule, type AppLatestPhoto, type AppUploadPhoto} from './app'

const LATEST_EXPIRATION = 60
const LATEST_TIMEOUT = 10_000
const UPLOAD_TIMEOUT = 30_000
const MIN_WIDTH = 10

let lastCreated: number | null = null

function withTimeout<T>(ms: number, run: (resolve: (value: T) => void, reject: (reason: Error) => void) => void): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms)
        run(value => {
            clearTimeout(timer)
            resolve(value)
        }, reason => {
            clearTimeout(timer)
            reject(reason)
        })
    })
}

export function latestPhoto(): Promise<AppLatestPhoto> {
    const eeui = appModule('eeui')
    if (!eeui) {
        return Promise.reject(new Error('not app'))
    }
    return withTimeout(LATEST_TIMEOUT, (resolve, reject) => eeui.getLatestPhoto(result => {
        if (result.status !== 'success'
            || !(result.thumbnail?.width >= MIN_WIDTH) || !result.thumbnail.base64
            || !(result.original?.width >= MIN_WIDTH) || !result.original.path) {
            reject(new Error(result.error || 'no photo'))
            return
        }
        if (result.created + LATEST_EXPIRATION < Date.now() / 1000 || result.created === lastCreated) {
            reject(new Error('photo expired'))
            return
        }
        lastCreated = result.created
        resolve(result)
    }))
}

/** 上传成功时为接口返回的 data */
export function uploadPhoto(params: AppUploadPhoto, onReady?: (id: string) => void): Promise<unknown> {
    const eeui = appModule('eeui')
    if (!eeui) {
        return Promise.reject(new Error('not app'))
    }
    return withTimeout(UPLOAD_TIMEOUT, (resolve, reject) => eeui.uploadPhoto(params, result => {
        if (result.status === 'ready') {
            onReady?.(result.id)
            return
        }
        if (result.status !== 'success') {
            reject(new Error(result.error || 'upload failed'))
            return
        }
        if (result.data.ret !== 1) {
            reject(new UploadError(result.data.msg || '', 200, result.data))
            return
        }
        resolve(result.data.data)
    }))
}

export function cancelUploadPhoto(id: string): void {
    appModule('eeui')?.cancelUploadPhoto(id, () => {})
}
