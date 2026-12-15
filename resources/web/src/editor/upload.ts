/**
 * 编辑器里上传图片 / 文件（富文本、Markdown 共用，插入方式由调用方给）
 * - 图片：服务端按 2048×2048 等比缩小（同旧版），一次最多 50 张，先校验格式与大小
 * - 文件：按附件上传（见 attachment.ts），插入"名称 (大小)"链接
 * - 粘贴 / 拖入：图片按图片、其余按文件；pos 为插入位置，原样交给插入函数
 * - uploading 计数，组件据此显示"正在上传文件..."遮罩
 */
import {ref} from 'vue'
import {CHUNK_THRESHOLD} from '@/api/chunked-upload'
import {IMAGE_EXTS} from '@/dialog/message-file'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {IMAGE_MAX_SIZE, uploadImage} from '@/upload/image'
import {formatSize} from '@/utils/size'
import {checkFile, normalizeImageFile} from '@/utils/upload'
import {type Attachment, uploadAttachment} from './attachment'

const IMAGE_CROP = {width: 2048, height: 2048, whcut: 'percentage'} as const
export const IMAGE_MAX_COUNT = 50

export interface UploadInserter<P> {
    image: (url: string, file: File, pos?: P) => void
    file: (data: Attachment, pos?: P) => void
}

export function useEditorUpload<P = number>(insert: UploadInserter<P>) {
    const uploading = ref(0)

    function uploadImages(files: File[], pos?: P) {
        if (files.length > IMAGE_MAX_COUNT) {
            void dialog.warning($L('最多只能上传 (*) 张图片。', IMAGE_MAX_COUNT))
        }
        for (const raw of files.slice(0, IMAGE_MAX_COUNT)) {
            const file = normalizeImageFile(raw, IMAGE_EXTS)
            const problem = checkFile(file, {format: [...IMAGE_EXTS], maxSize: file.size < CHUNK_THRESHOLD ? IMAGE_MAX_SIZE : 0})
            if (problem) {
                const format = problem === 'format'
                void dialog.warning({
                    title: format ? $L('文件格式不正确') : $L('超出文件大小限制'),
                    content: format
                        ? $L('文件 (*) 格式不正确，请上传 jpg、jpeg、webp、gif、png 格式的图片。', file.name)
                        : $L('文件 (*) 太大，不能超过：(*)', file.name, formatSize(IMAGE_MAX_SIZE * 1024)),
                })
                continue
            }
            uploading.value++
            uploadImage(file, IMAGE_CROP, () => {}).then(image => insert.image(image.url, file, pos)).catch(error => {
                void dialog.warning({
                    title: $L('上传失败'),
                    content: $L('文件 (*) 上传失败 (*)', file.name, error instanceof Error ? error.message : ''),
                })
            }).finally(() => uploading.value--)
        }
    }

    function uploadFiles(files: File[], pos?: P) {
        for (const file of files) {
            uploading.value++
            void uploadAttachment(file).then(data => {
                if (data) {
                    insert.file(data, pos)
                }
            }).finally(() => uploading.value--)
        }
    }

    /** 粘贴 / 拖入的文件：图片按图片上传，其余按文件上传；没有文件时返回 false 交给默认处理 */
    function insertFiles(files: FileList | File[] | undefined, pos?: P): boolean {
        const list = [...files ?? []]
        if (list.length === 0) {
            return false
        }
        const images = list.filter(file => file.type.startsWith('image/'))
        uploadImages(images, pos)
        uploadFiles(list.filter(file => !images.includes(file)), pos)
        return true
    }

    return {uploading, uploadImages, uploadFiles, insertFiles}
}
