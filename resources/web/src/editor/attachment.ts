/**
 * 编辑器里上传附件（富文本、Markdown 共用）：传到 system/fileupload，≥ 10MB 走分片（场景 generic_file）；插入"名称 (大小)"链接由调用方做
 * - 格式白名单同旧版；单个大小上限取系统设置
 * - 格式 / 大小不对、上传失败都弹窗说明，返回 null
 */
import {CHUNK_THRESHOLD, chunkedUpload} from '@/api/chunked-upload'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {socketFd} from '@/realtime/socket'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import {checkFile, UploadError, uploadFile} from '@/utils/upload'

export const ATTACHMENT_EXTS = [
    'jpg', 'jpeg', 'webp', 'png', 'gif', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'esp', 'pdf', 'rar', 'zip', 'gz',
    'ai', 'avi', 'bmp', 'cdr', 'eps', 'mov', 'mp3', 'mp4', 'pr', 'psd', 'svg', 'tif',
] as const

export interface Attachment {
    url: string
    name: string
    /** KB（接口返回，保留 2 位小数） */
    size: number
    /** 精确字节数（上传时的原生 File.size，优先用于显示，避免小文件按 KB 折算产生误差） */
    bytes?: number
}

/** 链接文字："名称 (大小)" */
export function attachmentTitle(file: Attachment): string {
    return `${file.name} (${formatSize(file.bytes ?? file.size * 1024)})`
}

async function request(file: File): Promise<Attachment> {
    const headers = {token: useUserStore().token, fd: socketFd()}
    if (file.size >= CHUNK_THRESHOLD) {
        return await chunkedUpload({file, scene: 'generic_file', headers}) as Attachment
    }
    const result = await uploadFile({action: apiUrl('system/fileupload'), file, name: 'files', headers}) as {ret?: number, msg?: string, data?: Attachment} | undefined
    if (result?.ret !== 1 || !result.data) {
        throw new UploadError(result?.msg || $L('网络异常，请稍后重试。'), 200, result)
    }
    return result.data
}

export async function uploadAttachment(file: File): Promise<Attachment | null> {
    const maxSize = useSystemStore().uploadLimit
    const problem = checkFile(file, {format: [...ATTACHMENT_EXTS], maxSize})
    if (problem === 'format') {
        void dialog.warning({
            title: $L('文件格式不正确'),
            content: $L('文件 (*) 格式不正确，仅支持上传：(*)', file.name, ATTACHMENT_EXTS.join(',')),
        })
        return null
    }
    if (problem === 'size') {
        void dialog.warning({
            title: $L('超出文件大小限制'),
            content: $L('文件 (*) 太大，不能超过：(*)', file.name, formatSize(maxSize * 1024)),
        })
        return null
    }
    try {
        const data = await request(file)
        return {...data, bytes: file.size}
    } catch (error) {
        void dialog.warning({
            title: $L('上传失败'),
            content: $L('文件 (*) 上传失败，(*)', file.name, error instanceof Error ? error.message : ''),
        })
        return null
    }
}
