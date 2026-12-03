/**
 * 大文件分片上传：upload/init → upload/chunk × N → upload/merge
 * - 调用方按 file.size >= CHUNK_THRESHOLD 决定走这里还是普通上传
 * - 先在主线程算 MD5（每 2MB 让出一次，界面不卡）；同用户传过同一文件时服务端直接秒传
 * - 服务端记着已收的分片，同一文件再发到同一目标时只补传缺的（续传）
 * - 3 个并发，网络失败每片重试 3 次（500ms / 1s / 2s），分片会话失效这类业务错误不重试
 * - 进度：算 MD5 占 0–5，上传 5–95，合并 95–100
 * - 取消：abort signal；已拿到 upload_id 的同时通知服务端清掉分片（cancelChunkedUpload）
 */
import SparkMD5 from 'spark-md5'
import {apiUrl} from '@/platform/url'
import {UploadError, uploadFile} from '@/utils/upload'
import {API_NETWORK_ERROR, ApiError, post, type ApiData, type ApiResult} from './client'

export const CHUNK_THRESHOLD = 10 * 1024 * 1024

export type ChunkedScene = 'file_cabinet' | 'dialog_file' | 'image' | 'generic_file'

export interface ChunkedUploadOptions {
    file: File
    scene: ChunkedScene
    /** 合并时交给服务端的业务参数（如 dialog_ids、reply_id） */
    sceneParams?: ApiData
    /** 请求头（token、fd 等） */
    headers: Record<string, string>
    onProgress?: (percent: number) => void
    /** 拿到 upload_id 时回调（秒传不会触发），取消时要用 */
    onStart?: (uploadId: string) => void
    signal?: AbortSignal
}

interface InitData {
    done?: boolean
    upload_id: string
    chunk_size: number
    chunk_count: number
    received?: number[]
}

const CONCURRENCY = 3
const RETRY_MAX = 3
const HASH_READ = 2 * 1024 * 1024

// 服务端的业务错误：再试也一样，立即失败
const NON_RETRYABLE = new Set([
    '上传会话不存在或已过期',
    '上传会话归属错误',
    '分片序号超出范围',
    '分片大小不符合预期',
    '末尾分片大小不符合预期',
])

function aborted(): UploadError {
    return new UploadError('aborted', 0, undefined, true)
}

async function md5(file: File, signal: AbortSignal | undefined, onProgress: (ratio: number) => void): Promise<string> {
    const spark = new SparkMD5.ArrayBuffer()
    for (let offset = 0; offset < file.size; offset += HASH_READ) {
        if (signal?.aborted) {
            throw aborted()
        }
        const end = Math.min(offset + HASH_READ, file.size)
        spark.append(await file.slice(offset, end).arrayBuffer())
        onProgress(end / file.size)
        await new Promise(resolve => setTimeout(resolve, 0))
    }
    return spark.end().toLowerCase()
}

/** 接口出错统一成 UploadError（取消时 aborted 为 true）；服务端返回的业务错误同分片一样记 status 200，调用方据此显示原因 */
async function call<T>(path: string, data: ApiData, signal?: AbortSignal): Promise<T> {
    try {
        const {data: result} = await post<T>(path, data, {signal, checkNetwork: false})
        return result
    } catch (error) {
        if (signal?.aborted) {
            throw aborted()
        }
        const business = error instanceof ApiError && error.ret !== API_NETWORK_ERROR
        throw new UploadError(error instanceof Error ? error.message : String(error), business ? 200 : 0, error instanceof ApiError ? error.data : undefined)
    }
}

async function uploadChunk(uploadId: string, index: number, blob: Blob, headers: Record<string, string>, signal?: AbortSignal): Promise<void> {
    let lastError: Error = new Error('chunk failed')
    for (let attempt = 0; attempt <= RETRY_MAX; attempt++) {
        if (signal?.aborted) {
            throw aborted()
        }
        try {
            const result = await uploadFile({
                action: apiUrl('upload/chunk'),
                file: new File([blob], 'blob'),
                name: 'blob',
                data: {upload_id: uploadId, index: String(index)},
                headers,
                signal,
            }) as Partial<ApiResult> | undefined
            if (result?.ret === 1) {
                return
            }
            lastError = new UploadError(result?.msg || 'chunk failed', 200, result)
        } catch (error) {
            if (error instanceof UploadError && error.aborted) {
                throw error
            }
            lastError = error instanceof Error ? error : new Error(String(error))
        }
        if (NON_RETRYABLE.has(lastError.message)) {
            break
        }
        if (attempt < RETRY_MAX) {
            await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt))
        }
    }
    throw lastError
}

/** 分片上传，返回合并接口的 data（与该场景的普通上传接口一致） */
export async function chunkedUpload({file, scene, sceneParams = {}, headers, onProgress, onStart, signal}: ChunkedUploadOptions): Promise<unknown> {
    const progress = (percent: number) => onProgress?.(Math.round(percent))

    const hash = await md5(file, signal, ratio => progress(ratio * 5))
    const init = await call<InitData>('upload/init', {hash, size: file.size, name: file.name, scene, scene_params: sceneParams}, signal)
    if (init.done) {
        progress(100)
        return init
    }
    const {upload_id: uploadId, chunk_size: chunkSize, chunk_count: chunkCount} = init
    onStart?.(uploadId)

    const received = new Set((init.received ?? []).map(Number))
    const todo = Array.from({length: chunkCount}, (_, index) => index).filter(index => !received.has(index))
    let done = received.size
    progress(5 + done / chunkCount * 90)

    // 每个 worker 依次取下一片，某片失败后其余 worker 停下
    let cursor = 0
    let failure: unknown = null
    const worker = async () => {
        while (!failure && cursor < todo.length) {
            const index = todo[cursor++]!
            const start = index * chunkSize
            try {
                await uploadChunk(uploadId, index, file.slice(start, Math.min(start + chunkSize, file.size)), headers, signal)
                done++
                progress(5 + done / chunkCount * 90)
            } catch (error) {
                failure ??= error
            }
        }
    }
    await Promise.all(Array.from({length: Math.min(CONCURRENCY, Math.max(todo.length, 1))}, worker))
    if (failure) {
        throw failure
    }
    const data = await call<unknown>('upload/merge', {upload_id: uploadId}, signal)
    progress(100)
    return data
}

/** 通知服务端放弃一次分片上传（失败不要紧，服务端 24 小时后自动清理） */
export function cancelChunkedUpload(uploadId: string): void {
    post('upload/cancel', {upload_id: uploadId}, {checkNetwork: false}).catch(() => {})
}
