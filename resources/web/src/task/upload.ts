/**
 * 任务附件上传的限制（任务详情、新建任务的描述里上传用）：格式白名单与单个文件大小
 */
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {formatSize} from '@/utils/size'

export const TASK_FILE_FORMATS: readonly string[] = [
    'jpg', 'jpeg', 'webp', 'png', 'gif', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'esp', 'pdf',
    'rar', 'zip', 'gz', 'ai', 'avi', 'bmp', 'cdr', 'eps', 'mov', 'mp3', 'mp4', 'pr', 'psd', 'svg', 'tif',
]

/** 单个文件最大（KB） */
export const TASK_FILE_MAX_KB = 1024000

export type TaskFileProblem = 'format' | 'size'

/** 文件不能传的原因，能传为 null */
export function taskFileProblem(file: {name: string, size: number}): TaskFileProblem | null {
    const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
    if (!TASK_FILE_FORMATS.includes(ext)) {
        return 'format'
    }
    return file.size > TASK_FILE_MAX_KB * 1024 ? 'size' : null
}

/** 校验并弹窗提示，返回能传的文件 */
export function acceptTaskFiles<T extends {name: string, size: number}>(files: readonly T[]): T[] {
    return files.filter(file => {
        const problem = taskFileProblem(file)
        if (problem === 'format') {
            void dialog.warning({title: $L('文件格式不正确'), content: $L('文件(*)格式不正确，仅支持上传：(*)', file.name, TASK_FILE_FORMATS.join(','))})
        } else if (problem === 'size') {
            void dialog.warning({title: $L('超出文件大小限制'), content: $L('文件(*)太大，不能超过：(*)', file.name, formatSize(TASK_FILE_MAX_KB * 1024))})
        }
        return !problem
    })
}
