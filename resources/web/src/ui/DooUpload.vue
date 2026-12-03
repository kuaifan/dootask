<script setup lang="ts">
/**
 * 文件上传：utils/upload.ts 的薄包装，没有外观；默认插槽是触发区（点它弹出选文件），不放插槽时由使用方 ref 调 choose()
 *
 * <DooUpload :action="url" :headers="headers" :format="['jpg', 'png']" :max-size="2048" @success="onSuccess"><DooButton>{{ $L('上传') }}</DooButton></DooUpload>
 *
 * - 文件依次过 beforeUpload、format（扩展名，不分大小写）、maxSize（KB）三道关，然后排队上传，最多同时 maxConcurrent 个
 *   （beforeUpload 在前：使用方自己接管的文件，如分片上传的大文件，不受 maxSize 限制）
 * - beforeUpload(file)：返回 false 取消；返回 Promise 时等它 resolve，resolve 出 File / Blob 就改传它，reject 取消
 * - directory 模式表单里额外带 webkitRelativePath（文件在所选文件夹里的相对路径）
 * - 组件不保存列表：每个文件一个响应式的 UploadItem（utils/upload.ts），随事件交给使用方，要列表就自己存；成功后 1 秒 showProgress 变 false
 *
 * 事件：start(item)、progress(item, event)、success(response, item)、error(error, item)、format-error(file)、exceeded-size(file)
 * 方法：choose()、uploadFiles(files)（拖放 / 粘贴拿到的 FileList）、upload(file)、cancel(uid)
 */
import {onBeforeUnmount, reactive} from 'vue'
import {checkFile, chooseFiles, createLimiter, uploadFile, type UploadError, type UploadItem} from '@/utils/upload'

const {headers = {}, data = {}, name = 'file', format = [], maxSize = 0, maxConcurrent = 3, ...props} = defineProps<{
    action: string
    headers?: Record<string, string | null | undefined>
    data?: Record<string, string | Blob>
    /** 表单里的文件字段名 */
    name?: string
    multiple?: boolean
    /** 选文件对话框的类型过滤，只影响对话框，真正的校验看 format */
    accept?: string
    format?: string[]
    /** 单位 KB，0 不限 */
    maxSize?: number
    maxConcurrent?: number
    beforeUpload?: (file: File) => boolean | void | Promise<File | Blob | void>
    /** 选文件夹（webkitdirectory） */
    directory?: boolean
    disabled?: boolean
}>()

const emit = defineEmits<{
    'start': [item: UploadItem]
    'progress': [item: UploadItem, event: ProgressEvent]
    'success': [response: unknown, item: UploadItem]
    'error': [error: UploadError, item: UploadItem]
    'format-error': [file: File]
    'exceeded-size': [file: File]
}>()

defineSlots<{
    default?(): unknown
}>()

let seq = 1
const controllers = new Map<number, AbortController>()
// 并发数只在创建时定下
const run = createLimiter(Math.max(1, maxConcurrent))

onBeforeUnmount(() => {
    controllers.forEach(controller => controller.abort())
    controllers.clear()
})

function choose() {
    if (props.disabled) {
        return
    }
    void chooseFiles({multiple: props.multiple, accept: props.accept, directory: props.directory}).then(uploadFiles)
}

function uploadFiles(files: FileList | File[] | null | undefined) {
    if (props.disabled || !files) {
        return
    }
    const list = Array.from(files)
    for (const file of props.multiple ? list : list.slice(0, 1)) {
        upload(file)
    }
}

function upload(file: File) {
    const before = props.beforeUpload?.(file)
    if (before instanceof Promise) {
        // beforeUpload 处理后的 Blob 包成同名 File
        before.then(processed => {
            post(processed instanceof File ? processed : processed instanceof Blob ? new File([processed], file.name, {type: processed.type}) : file)
        }, () => {})
    } else if (before !== false) {
        post(file)
    }
}

function post(file: File) {
    const reason = checkFile(file, {format, maxSize})
    if (reason) {
        if (reason === 'format') {
            emit('format-error', file)
        } else {
            emit('exceeded-size', file)
        }
        return
    }
    const item = reactive<UploadItem>({
        uid: Date.now() + seq++,
        name: file.name,
        size: file.size,
        status: 'uploading',
        percentage: 0,
        showProgress: true,
        response: null,
    })
    const controller = new AbortController()
    controllers.set(item.uid, controller)
    // 发起时定下地址与参数：排队期间使用方改了 action / data 不影响已选的文件
    const formData = {...data}
    if (props.directory && file.webkitRelativePath) {
        formData.webkitRelativePath = file.webkitRelativePath
    }
    const options = {
        action: props.action,
        file,
        name,
        data: formData,
        headers: {...headers},
        signal: controller.signal,
        onProgress: (percent: number, event: ProgressEvent) => {
            item.percentage = percent
            emit('progress', item, event)
        },
    }
    emit('start', item)
    run(() => uploadFile(options)).then(response => {
        item.status = 'finished'
        item.response = response
        emit('success', response, item)
        setTimeout(() => {
            item.showProgress = false
        }, 1000)
    }, (error: UploadError) => {
        if (error.aborted) {
            return
        }
        item.status = 'fail'
        emit('error', error, item)
    }).finally(() => {
        controllers.delete(item.uid)
    })
}

/** 取消上传（排队中或上传中都算），返回是否取消到了；取消的文件不再触发任何事件 */
function cancel(uid: number): boolean {
    const controller = controllers.get(uid)
    if (!controller) {
        return false
    }
    controller.abort()
    controllers.delete(uid)
    return true
}

defineExpose({choose, uploadFiles, upload, cancel})
</script>

<template>
    <div :class="disabled && 'cursor-not-allowed'" @click="choose">
        <slot />
    </div>
</template>
