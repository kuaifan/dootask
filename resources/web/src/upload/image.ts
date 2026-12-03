/**
 * 图片上传与图片空间（头像、群头像、举报截图等用，组件见 ImageUpload.vue）
 * - 上传 system/imgupload：服务端按 width / height / whcut 裁剪（cover 裁满、contain 等比、percentage 按比例缩小）
 *   ≥ 10MB 走分片上传（scene image，裁剪参数一并交给服务端）
 * - App 原生页选好的图片以 base64（带 data:image 前缀）交给 system/imgupload，超时放宽到 60 秒
 * - 图片空间 system/imgview：按目录列出服务器上传过的图片，非根目录第一项是"..."（返回上一级）
 */
import {CHUNK_THRESHOLD, chunkedUpload} from '@/api/chunked-upload'
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import {IMAGE_EXTS} from '@/dialog/message-file'
import {apiUrl} from '@/platform/url'
import {socketFd} from '@/realtime/socket'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import {checkFile, UploadError, uploadFile} from '@/utils/upload'

/** 一张已上传的图片：url 完整地址，path 服务端相对路径（提交时用），thumb 缩略图 */
export interface ImageValue {
    url: string
    path: string
    thumb: string
}

export interface ImageCrop {
    width: number
    height: number
    whcut: 'cover' | 'contain' | 'percentage'
}

/** 普通上传的大小上限（KB），分片上传不受限 */
export const IMAGE_MAX_SIZE = 10 * 1024

/** 上传前检查格式和大小，不合格弹提示并返回 false */
export function checkImageFile(file: File): boolean {
    if (checkFile(file, {format: [...IMAGE_EXTS]}) === 'format') {
        void dialog.warning({
            title: $L('文件格式不正确'),
            content: $L('文件 (*) 格式不正确，请上传 jpg、jpeg、webp、gif、png 格式的图片。', file.name),
        })
        return false
    }
    if (file.size < CHUNK_THRESHOLD && checkFile(file, {maxSize: IMAGE_MAX_SIZE}) === 'size') {
        void dialog.warning({
            title: $L('超出文件大小限制'),
            content: $L('文件 (*) 太大，不能超过：(*)', file.name, formatSize(IMAGE_MAX_SIZE * 1024)),
        })
        return false
    }
    return true
}

export interface BrowseItem extends ImageValue {
    type: 'dir' | 'file'
    title: string
}

/** 服务端地址：相对路径按服务器站点根拼 */
export function serverUrl(path: string): string {
    return apiUrl(/^(https?:)?\/\//.test(path) || path.startsWith('/') ? path : `../${path}`)
}

/** 缩略图地址（服务端按 __thumb 返回小图） */
export function thumbUrl(path: string): string {
    const url = serverUrl(path)
    return `${url}${url.includes('?') ? '&' : '?'}__thumb=true`
}

export async function uploadImage(file: File, crop: ImageCrop, onProgress: (percent: number) => void): Promise<ImageValue> {
    const headers = {token: useUserStore().token, fd: socketFd()}
    const params = {width: String(crop.width), height: String(crop.height), whcut: crop.whcut}
    if (file.size >= CHUNK_THRESHOLD) {
        return await chunkedUpload({file, scene: 'image', sceneParams: params, headers, onProgress}) as ImageValue
    }
    const result = await uploadFile({action: apiUrl('system/imgupload'), file, name: 'image', data: params, headers, onProgress}) as {ret?: number, msg?: string, data?: ImageValue} | undefined
    if (result?.ret !== 1 || !result.data) {
        throw new UploadError(result?.msg || $L('网络异常，请稍后重试。'), 200, result)
    }
    return result.data
}

export async function uploadImage64(image64: string, crop: ImageCrop): Promise<ImageValue> {
    const {data} = await post<ImageValue>('system/imgupload', {image64, ...crop}, {timeout: 60_000})
    return data
}

export async function browseImages(path: string): Promise<{dirs: BrowseItem[], files: BrowseItem[]}> {
    const {data} = await get<{dirs?: BrowseItem[], files?: BrowseItem[]}>('system/imgview', {path})
    return {dirs: data.dirs ?? [], files: data.files ?? []}
}
