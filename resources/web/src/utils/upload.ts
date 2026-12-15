/**
 * 文件上传工具：弹出选文件、格式 / 大小校验、带进度的 XHR 上传、并发限制
 * 模板里「点一块区域选文件并上传」用 DooUpload（ui/DooUpload.vue），它就是这几个函数的薄包装
 */

export interface ChooseOptions {
    multiple?: boolean
    /** 选文件对话框的类型过滤（只影响对话框） */
    accept?: string
    /** 选文件夹（webkitdirectory） */
    directory?: boolean
}

export interface CheckOptions {
    /** 允许的扩展名，不分大小写，空数组不限 */
    format?: string[]
    /** 单位 KB，0 不限 */
    maxSize?: number
}

export interface UploadOptions {
    action: string
    file: File
    /** 表单里的文件字段名 */
    name?: string
    /** 一并放进表单的键值 */
    data?: Record<string, string | Blob>
    /** 值为空的不发 */
    headers?: Record<string, string | null | undefined>
    onProgress?: (percent: number, event: ProgressEvent) => void
    signal?: AbortSignal
}

/** DooUpload 交给使用方的单个文件 */
export interface UploadItem {
    uid: number
    name: string
    size: number
    status: 'uploading' | 'finished' | 'fail'
    /** 0–100 */
    percentage: number
    showProgress: boolean
    response: unknown
}

/** 上传失败：status 为 HTTP 状态码（网络错误、取消为 0），response 为返回内容，aborted 为被取消 */
export class UploadError extends Error {
    constructor(message: string, readonly status: number, readonly response: unknown, readonly aborted = false) {
        super(message)
        this.name = 'UploadError'
    }
}

// 当前打开着的选文件 input（见 chooseFiles）
let pickingInput: HTMLInputElement | null = null

/** 弹出系统选文件对话框，返回选中的文件（用户取消时为空数组） */
export function chooseFiles({multiple = false, accept = '', directory = false}: ChooseOptions = {}): Promise<File[]> {
    // 放进页面并留住引用：游离的 input 在部分浏览器里会在选完之前被回收、收不到 change
    // 不是所有浏览器都有 cancel 事件，取消时可能残留一个隐藏 input，下次打开时清掉
    pickingInput?.remove()
    const input = document.createElement('input')
    pickingInput = input
    input.type = 'file'
    input.multiple = multiple
    input.webkitdirectory = directory
    if (accept) {
        input.accept = accept
    }
    input.style.display = 'none'
    document.body.appendChild(input)
    return new Promise(resolve => {
        const done = (files: File[]) => {
            input.remove()
            if (pickingInput === input) {
                pickingInput = null
            }
            resolve(files)
        }
        input.addEventListener('change', () => done(Array.from(input.files ?? [])), {once: true})
        input.addEventListener('cancel', () => done([]), {once: true})
        input.click()
    })
}

const IMAGE_MIME_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

const IMAGE_ONLY_WRAPPERS = new Set(['A', 'BODY', 'BR', 'CENTER', 'DIV', 'FIGURE', 'IMG', 'P', 'PICTURE', 'SECTION', 'SOURCE', 'SPAN'])

/** 拖进来 / 粘贴的内容里有没有文件夹 */
export function hasFolder(data: DataTransfer | null | undefined): boolean {
    return [...data?.items ?? []].some(item => item.kind === 'file' && item.webkitGetAsEntry()?.isDirectory === true)
}

/** 剪贴板里的文件列表：优先读 files，为空时兜底从 items 提取 */
export function clipboardFiles(data: DataTransfer | null | undefined): File[] {
    if (!data) {
        return []
    }
    const files = [...data.files]
    if (files.length > 0) {
        return files
    }
    return [...data.items ?? []]
        .filter(item => item.kind === 'file')
        .map(item => item.getAsFile())
        .filter((file): file is File => file !== null)
}

/** 剪贴板的 HTML 是否仅包含普通图片（如浏览器右键“复制图片”产生的片段，不含文字、表格、动画表情等） */
export function isImageOnlyHtml(html: string): boolean {
    if (!html.trim()) {
        return false
    }
    const body = new DOMParser().parseFromString(html, 'text/html').body
    body.querySelectorAll('style, script, noscript, template, meta, link').forEach(node => node.remove())
    const images = [...body.querySelectorAll('img')]
    if (images.length === 0 || images.some(img => img.classList.contains('emoticon'))) {
        return false
    }
    if ((body.textContent ?? '').replace(/[\s\u200B-\u200D\uFEFF]/g, '') !== '') {
        return false
    }
    return [...body.querySelectorAll('*')].every(node => IMAGE_ONLY_WRAPPERS.has(node.tagName))
}

/** 是否应走 HTML 粘贴而不是按本地图片文件插入（无文件、或剪贴板含图文混排/表格等非纯图片 HTML 时为 true） */
export function preferHtmlPaste(data: DataTransfer | null | undefined, files: File[]): boolean {
    if (files.length === 0) {
        return true
    }
    if (files.some(file => !file.type.startsWith('image/'))) {
        return false
    }
    const html = data?.getData('text/html') ?? ''
    return Boolean(html) && !isImageOnlyHtml(html)
}

/** 图片文件缺少有效扩展名时，按 MIME 类型补齐（如剪贴板无后缀或非常规后缀图片） */
export function normalizeImageFile(file: File, allowedExts: Iterable<string>): File {
    const allowed = new Set([...allowedExts].map(item => item.toLowerCase()))
    const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
    if (ext && allowed.has(ext)) {
        return file
    }
    const mimeExt = IMAGE_MIME_EXT[file.type.toLowerCase()]
    if (!mimeExt || !allowed.has(mimeExt)) {
        return file
    }
    const base = file.name ? file.name.replace(/\.[^.]+$/, '') || 'image' : 'image'
    return new File([file], `${base}.${mimeExt}`, {type: file.type, lastModified: file.lastModified})
}

/** 校验文件：通过返回 ''，否则返回不通过的原因 */
export function checkFile(file: File, {format = [], maxSize = 0}: CheckOptions = {}): '' | 'format' | 'size' {
    if (format.length > 0) {
        const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
        if (!format.some(item => item.toLowerCase() === ext)) {
            return 'format'
        }
    }
    if (maxSize && file.size > maxSize * 1024) {
        return 'size'
    }
    return ''
}

function parseResponse(xhr: XMLHttpRequest): unknown {
    const text = xhr.responseText
    if (!text) {
        return text
    }
    try {
        return JSON.parse(text) as unknown
    } catch {
        return text
    }
}

/** 上传一个文件（multipart POST）：2xx 时返回内容（能解析成 JSON 就解析），其余抛 UploadError */
export function uploadFile({action, file, name = 'file', data = {}, headers = {}, onProgress, signal}: UploadOptions): Promise<unknown> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new UploadError('aborted', 0, undefined, true))
            return
        }

        const form = new FormData()
        Object.entries(data).forEach(([key, value]) => form.append(key, value))
        form.append(name, file, file.name)

        const xhr = new XMLHttpRequest()
        const fail = (message: string, aborted = false) => reject(new UploadError(message, xhr.status, parseResponse(xhr), aborted))
        if (onProgress) {
            xhr.upload.onprogress = event => onProgress(event.total > 0 ? event.loaded / event.total * 100 : 0, event)
        }
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parseResponse(xhr))
            } else {
                fail(`${xhr.status} ${xhr.statusText}`.trim())
            }
        }
        xhr.onerror = () => fail('network error')
        xhr.onabort = () => fail('aborted', true)
        signal?.addEventListener('abort', () => xhr.abort(), {once: true})
        xhr.open('post', action, true)
        Object.entries(headers).forEach(([key, value]) => {
            if (value !== null && value !== undefined) {
                xhr.setRequestHeader(key, value)
            }
        })
        xhr.send(form)
    })
}

/** 并发限制：返回 run(task)，同时最多跑 limit 个，其余排队 */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
    let active = 0
    const waiting: (() => void)[] = []
    const next = () => {
        while (active < limit && waiting.length > 0) {
            active++
            waiting.shift()!()
        }
    }
    return <T>(task: () => Promise<T>) => new Promise<T>((resolve, reject) => {
        waiting.push(() => {
            task().then(resolve, reject).finally(() => {
                active--
                next()
            })
        })
        next()
    })
}
