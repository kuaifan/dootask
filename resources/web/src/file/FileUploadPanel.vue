<script setup lang="ts">
/**
 * 上传列表面板（文件页右下角，与打包列表同位置）：标题带数量、"清空已完成"；最多显示 100 条
 * - 每条显示名称（覆盖上传的前面带"[替换]"）与进度，失败时显示原因；可单条移除（上传中的同时中止）
 * - 点已上传成功的条目发 locate，由文件页跳到所在文件夹并定位
 */
import {computed} from 'vue'
import {CircleX, X} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {filePanel} from './panel'
import {useUploadStore, type UploadedFile} from './upload'

const MAX_SHOWN = 100

const {aboveBar = false} = defineProps<{
    /** 底部悬浮操作条显示中：横屏时让到操作条上方，免得盖住按钮 */
    aboveBar?: boolean
}>()

const emit = defineEmits<{
    locate: [file: UploadedFile]
}>()

const upload = useUploadStore()

const shown = computed(() => upload.tasks.slice(0, MAX_SHOWN))
const hasFinished = computed(() => upload.tasks.some(task => task.status !== 'uploading'))
</script>

<template>
    <div
        v-if="filePanel === 'upload' && upload.tasks.length > 0"
        class="absolute right-4 z-9 w-95 max-w-[calc(100%-32px)] rounded-lg border border-border bg-surface-overlay px-[26px] py-[14px] shadow-md"
        :class="windowState.portrait ? 'bottom-[calc(var(--safe-bottom)+86px)]' : aboveBar ? 'bottom-20' : 'bottom-4'"
    >
        <div class="text-[16px] font-bold text-text">
            {{ $L('上传列表') }} ({{ upload.tasks.length }})
            <em v-if="hasFinished" class="cursor-pointer pl-1 text-[12px] font-normal text-info not-italic" @click="upload.clearFinished()">{{ $L('清空已完成') }}</em>
        </div>
        <ul class="mt-3 max-h-125 overflow-x-hidden overflow-y-auto text-[14px] leading-[21px] text-text-2">
            <li
                v-for="task in shown"
                :key="task.uid"
                class="group relative py-1"
                :class="task.file && 'cursor-pointer'"
                @click="task.file && emit('locate', task.file)"
            >
                <div class="truncate pr-4 leading-[18px]" :title="task.file?.full_name ?? task.name">
                    <template v-if="task.file">
                        <em v-if="task.file.overwrite" class="pr-1 text-status-end not-italic">[{{ $L('替换') }}]</em>{{ task.file.full_name ?? task.name }}
                    </template>
                    <template v-else>{{ task.name }}</template>
                </div>
                <div v-if="task.status === 'error'" class="truncate text-[12px] leading-5 text-danger" :title="task.error">{{ task.error }}</div>
                <DooProgress v-else :percent="task.percent" :stroke-width="5" />
                <DooIcon
                    :icon="CircleX"
                    class="absolute top-[7px] -right-px hidden cursor-pointer text-[14px] group-hover:block touch:block"
                    @click.stop="upload.remove(task)"
                />
            </li>
        </ul>
        <DooIcon :icon="X" class="absolute top-[18px] right-[15px] cursor-pointer text-[16px] text-text-3" @click="filePanel = null" />
    </div>
</template>
