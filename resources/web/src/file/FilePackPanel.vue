<script setup lang="ts">
/**
 * 打包列表面板（文件页右下角）：标题带数量、"清空已完成"；每条显示进度，完成后名称可点下载；可单条移除
 */
import {computed} from 'vue'
import {CircleX, X} from 'lucide-vue-next'
import {downloadUrl} from '@/app/open'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {usePackStore} from './pack'
import {filePanel} from './panel'

const MAX_SHOWN = 100

const {aboveBar = false} = defineProps<{
    /** 底部悬浮操作条显示中：横屏时让到操作条上方，免得盖住按钮 */
    aboveBar?: boolean
}>()

const pack = usePackStore()

const shown = computed(() => pack.tasks.slice(0, MAX_SHOWN))
const hasFinished = computed(() => pack.tasks.some(task => task.percent >= 100))
</script>

<template>
    <div
        v-if="filePanel === 'pack' && pack.tasks.length > 0"
        class="absolute right-4 z-9 w-95 max-w-[calc(100%-32px)] rounded-lg border border-border bg-surface-overlay px-[26px] py-[14px] shadow-md"
        :class="windowState.portrait ? 'bottom-[calc(var(--safe-bottom)+86px)]' : aboveBar ? 'bottom-20' : 'bottom-4'"
    >
        <div class="text-[16px] font-bold text-text">
            {{ $L('打包列表') }}({{ pack.tasks.length }})
            <em v-if="hasFinished" class="cursor-pointer pl-1 text-[12px] font-normal text-info not-italic" @click="pack.clearFinished()">{{ $L('清空已完成') }}</em>
        </div>
        <ul class="mt-3 max-h-125 overflow-x-hidden overflow-y-auto text-[14px] leading-[21px] text-text-2">
            <li v-for="task in shown" :key="task.name" class="group relative py-1">
                <div class="truncate pr-4 leading-[18px]" :title="task.name">
                    <a v-if="task.percent >= 100" class="cursor-pointer text-primary" @click="downloadUrl(task.url, false)">{{ task.name }}</a>
                    <template v-else>{{ task.name }}</template>
                </div>
                <DooProgress :percent="task.percent" :stroke-width="5" />
                <DooIcon
                    :icon="CircleX"
                    class="absolute top-[7px] -right-px hidden cursor-pointer text-[14px] group-hover:block touch:block"
                    @click="pack.remove(task)"
                />
            </li>
        </ul>
        <DooIcon :icon="X" class="absolute top-[18px] right-[15px] cursor-pointer text-[16px] text-text-3" @click="filePanel = null" />
    </div>
</template>
