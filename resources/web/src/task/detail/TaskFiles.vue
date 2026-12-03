<script setup lang="ts">
/**
 * 任务详情的附件列表（最新在前，多于 50 个时只显示最新 50 个并提示总数）
 * - 点一行弹菜单：查看（图片进查看器，其余开文件预览窗口）、下载（确认后下载，负责人视角带部门范围）、删除（只读时没有）
 */
import {computed} from 'vue'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {downloadUrl, openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {useOwnerViewStore} from '@/project/owner-view'
import {runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {openMenu} from '@/ui/menu'
import {formatSize} from '@/utils/size'
import {useTaskDetailStore} from '../detail'
import type {Task, TaskFile} from '../types'

const {task, readonly = false} = defineProps<{
    task: Task
    readonly?: boolean
}>()

const IMAGE_EXTS = ['jpg', 'jpeg', 'webp', 'gif', 'png']

const detailStore = useTaskDetailStore()
const ownerView = useOwnerViewStore()

const files = computed(() => detailStore.taskFiles(task.id).sort((a, b) => b.id - a.id))
const isImage = (file: TaskFile) => IMAGE_EXTS.includes(file.ext.toLowerCase())

function onClick(event: MouseEvent, file: TaskFile) {
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('查看附件'), command: 'view'},
            {label: $L('下载附件'), command: 'down'},
            ...readonly ? [] : [{label: $L('删除附件'), command: 'delete', danger: true}],
        ],
        onSelect: item => {
            if (item.command === 'view') {
                view(file)
            } else if (item.command === 'down') {
                download(file)
            } else if (item.command === 'delete') {
                remove(file)
            }
        },
    })
}

function view(file: TaskFile) {
    if (isImage(file)) {
        const list = files.value.filter(isImage).map(item => ({src: item.path, width: 0, height: 0}))
        runCommand('media.preview', {index: file.path, list})
        return
    }
    openWindow(apiUrl(`../single/file/task/${file.id}`), {name: `file-task-${file.id}`, title: `${file.name} (${formatSize(file.size)})`})
}

function download(file: TaskFile) {
    void dialog.confirm({
        title: $L('下载文件'),
        okText: $L('立即下载'),
        content: `${file.name} (${formatSize(file.size)})`,
        onOk: () => {
            const departments = ownerView.query()
            const query = new URLSearchParams({file_id: String(file.id), ...departments ? {department_owner_ids: departments} : {}})
            downloadUrl(apiUrl(`project/task/filedown?${query}`))
        },
    })
}

function remove(file: TaskFile) {
    void dialog.confirm({
        title: $L('删除文件'),
        okType: 'danger',
        content: $L('你确定要删除文件【(*)】吗？', file.name),
        onOk: () => {
            detailStore.forgetFiles([file.id])
            post('project/task/filedelete', {file_id: file.id}).catch(error => {
                alertApiError(error)
                detailStore.loadFiles(task.id).catch(() => {})
            })
        },
    })
}
</script>

<template>
    <ul class="flex flex-col gap-1">
        <li v-if="(task.file_num ?? 0) > 50" class="text-[12px] text-text-4">{{ $L('共(*)个文件，仅显示最新50个', task.file_num) }}</li>
        <li v-for="file in files" :key="file.id" class="group/file flex h-6 cursor-pointer items-center" @click="onClick($event, file)">
            <img v-if="file.thumb" :src="file.thumb" class="size-4 shrink-0 object-contain" alt="">
            <span class="line-clamp-1 min-w-0 pl-2 break-all text-text-2 group-hover/file:text-text">{{ file.name }}</span>
            <span class="shrink-0 pl-2 text-[12px] text-text-4 group-hover/file:text-text-3">{{ formatSize(file.size) }}</span>
        </li>
    </ul>
</template>
