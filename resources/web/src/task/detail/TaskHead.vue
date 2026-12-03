<script setup lang="ts">
/**
 * 任务详情顶栏：状态圈 + 工作流状态 / 已归档（点开操作菜单）、项目 / 列表 / 编号、右侧独立窗口（Electron 主窗口）与更多菜单
 * - 只读（负责人视角）时没有菜单，状态只显示
 * - 窄屏页面里滚动时吸顶（sticky）；窄屏任务页更多菜单放在页面标题栏（pageMenu），顶栏没有右侧按钮
 *   隐藏了系统标题栏的独立窗口里吸顶时上下边距一样，内容居中，Windows 系统按钮（高为中线的两倍）正好到底边
 * - 任务弹窗没有右侧讨论栏时（modal）右侧按钮让出弹窗的关闭键
 * - 骨架屏也用它（任务数据已在本地时先把头部画出来）
 */
import {computed} from 'vue'
import {Ellipsis} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {titleBarHidden} from '@/app/title-bar'
import {env} from '@/platform/env'
import {DooNewWindow} from '@/dialog/icons'
import {useColumnStore} from '@/project/columns'
import {useProjectStore} from '@/project/store'
import {flowTone} from '../flow-tone'
import TaskMenu from '../TaskMenu.vue'
import type {Task} from '../types'

const {task, readonly = false, sticky = false, pageMenu = false, modal = false} = defineProps<{
    task: Task
    readonly?: boolean
    /** 窄屏页面里滚动时吸顶 */
    sticky?: boolean
    /** 更多菜单在页面标题栏（窄屏任务页），顶栏不放右侧按钮 */
    pageMenu?: boolean
    /** 右上角有弹窗的关闭键（任务弹窗没有右侧讨论栏时） */
    modal?: boolean
}>()

const emit = defineEmits<{
    /** 点了独立窗口 */
    openWindow: []
}>()

const projectStore = useProjectStore()
const columnStore = useColumnStore()

const projectName = computed(() => task.project_id ? String(task['project_name'] ?? projectStore.find(task.project_id)?.name ?? '') : '')
const columnName = computed(() => task.column_id ? String(task['column_name'] ?? columnStore.columns.find(column => column.id === task.column_id)?.name ?? '') : '')
const tone = computed(() => flowTone(task.flow_item_status, task.flow_item_color))
const tagClass = 'h-[26px] shrink-0 rounded px-2 text-[14px] leading-6'
const tags = computed(() => [
    ...task.flow_item_name
        ? [{
                text: task.flow_item_name,
                class: [tagClass, tone.value ? 'bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] text-(--flow-tone)' : 'border border-primary text-primary'],
                style: tone.value ? {'--flow-tone': tone.value} : undefined,
            }]
        : [],
    ...task.archived_at
        ? [{
                text: $L('已归档'),
                class: [tagClass, 'bg-[color-mix(in_srgb,var(--color-status-archived)_10%,transparent)] text-(--color-status-archived)'],
                style: undefined,
            }]
        : [],
])
const nav = computed(() => [projectName.value, columnName.value, task.id ? String(task.id) : ''].filter(Boolean))
</script>

<template>
    <div
        class="ml-[5px] flex shrink-0 items-center border-b border-separator pb-2.5 text-text-3"
        :class="sticky ? ['sticky top-0 z-1 h-[58px] bg-surface', titleBarHidden ? 'pt-2.5' : 'pt-3.5', pageMenu && 'pr-1'] : 'relative h-[42px]'"
    >
        <TaskMenu v-if="!readonly" :task :colors="false" class="mr-3 text-[18px]">
            <span v-if="tags.length > 0" class="ml-3 flex gap-2">
                <span v-for="item in tags" :key="item.text" :class="item.class" :style="item.style">{{ item.text }}</span>
            </span>
        </TaskMenu>
        <span v-else-if="tags.length > 0" class="mr-3 flex gap-2">
            <span v-for="item in tags" :key="item.text" :class="item.class" :style="item.style">{{ item.text }}</span>
        </span>
        <!-- 独立窗口里外层空白拖动窗口，面包屑文字本身不拖，可以选中复制 -->
        <div class="flex min-w-0 flex-1 items-center">
            <div class="titlebar-no-drag min-w-0 overflow-x-auto text-[12px] whitespace-nowrap select-text [scrollbar-width:none]">
                <template v-for="(item, index) in nav" :key="index">
                    <span v-if="index > 0" class="px-1.5 text-text-4">/</span>
                    <span>{{ item }}</span>
                </template>
            </div>
        </div>
        <div v-if="!pageMenu" class="flex shrink-0 items-center gap-4 text-[22px] max-[320px]:hidden" :class="modal ? 'mx-8' : 'mr-0.5 ml-8'">
            <span v-if="env.isMainWindow" v-tooltip="$L('独立窗口显示')" class="flex cursor-pointer items-center hover:text-text-2" @click="emit('openWindow')">
                <DooIcon :icon="DooNewWindow" />
            </span>
            <TaskMenu v-if="!readonly" :task :colors="false" :icon="Ellipsis" :completed-icon="Ellipsis" class="text-[22px] [&>*]:text-text-2" />
        </div>
    </div>
</template>
