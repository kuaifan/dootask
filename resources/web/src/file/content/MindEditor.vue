<script setup lang="ts">
/**
 * 思维导图编辑器（站点 minder/ 的 iframe，协议 app: 'minder'）：铺满父元素
 * - ready 后发主题和内容；content 回传内容；save emit save
 * - 内容兜底见 mind.ts（只用于显示，不改外面的数据）
 * - 主题：深色下浅底主题改用深色配色显示，不改文件里存的主题；切换深浅色实时同步
 * - 左下快捷栏：缩放 10–300%、图形和样式（只读时隐藏）、展开层级、居中、移动（拖动画布，只读时默认开）
 * - exportImage(type, name)：导出 PNG / PDF，文件名没给时取根节点文字（都没有时"无标题"）
 */
import {ref, useTemplateRef, watch} from 'vue'
import {Hand, ListCollapse, LocateFixed, Palette, Shapes, ZoomIn} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {themeName} from '@/system/theme'
import type {FileContentData} from './content'
import FileFrame from './FileFrame.vue'
import {canonicalMind, mindContent} from './mind'
import templateSprite from './mind-templates.png'

const {readonly = false} = defineProps<{
    readonly?: boolean
}>()

const model = defineModel<FileContentData>({required: true})

const emit = defineEmits<{
    save: []
}>()

const TEMPLATES = ['default', 'structure', 'filetree', 'right', 'fish-bone', 'tianpan']
const THEMES = [
    ['fresh-blue', $L('天空蓝')],
    ['wire', $L('线框')],
    ['fish', $L('鱼骨图')],
    ['classic', $L('脑图经典')],
    ['classic-compact', $L('紧凑经典')],
    ['snow', $L('温柔冷光')],
    ['snow-compact', $L('紧凑冷光')],
    ['tianpan', $L('经典天盘')],
    ['tianpan-compact', $L('紧凑天盘')],
] as const
const LEVELS = [
    [1, $L('展开到一级节点')],
    [2, $L('展开到二级节点')],
    [3, $L('展开到三级节点')],
    [4, $L('展开到四级节点')],
    [5, $L('展开到五级节点')],
    [99, $L('展开全部节点')],
] as const
/** 命令执行后等导图处理完再恢复移动模式 */
const HAND_RESTORE_DELAY = 300

const frame = useTemplateRef<InstanceType<typeof FileFrame>>('frame')
const loading = ref(true)
const hand = ref(readonly)
const zoom = ref(100)
const src = apiUrl(`../minder/index.html?type=manual&readonly=${readonly ? 'yes' : 'no'}`)
/** 最近一次发给 / 收到导图的原始串，相同的不再重复下发 */
let synced = ''
/** 最近一次同步到导图的规范化内容：初始化兜底和切换主题引起的无实质变化回传不改写 model（避免误标「未保存」） */
let baseline = ''
let handTimer: ReturnType<typeof setTimeout> | undefined

/** 内容是响应式代理，postMessage 克隆不了，转成纯 JSON 再发 */
function post(message: Record<string, unknown>) {
    frame.value?.post(JSON.parse(JSON.stringify({app: 'minder', ...message})))
}

function sendContent() {
    synced = JSON.stringify(model.value)
    const content = mindContent(model.value, $L('默认节点'))
    baseline = canonicalMind(content)
    post({action: 'setContent', content})
}

function onMessage(data: Record<string, unknown>) {
    if (data['app'] !== 'minder') {
        return
    }
    switch (data['action']) {
        case 'ready':
            loading.value = false
            post({action: 'setTheme', theme: themeName.value})
            sendContent()
            break
        case 'content': {
            const incoming = data['content'] as FileContentData
            const nextCanonical = canonicalMind(incoming)
            if (nextCanonical === baseline) {
                break
            }
            baseline = nextCanonical
            model.value = incoming
            synced = JSON.stringify(model.value)
            break
        }
        case 'save':
            emit('save')
            break
    }
}

function execCommand(command: string, value?: unknown) {
    post({action: 'command', command, value})
    if (command === 'goCenter' || command === 'removeAllSelected') {
        return
    }
    clearTimeout(handTimer)
    handTimer = setTimeout(() => hand.value && post({action: 'commandAlways', command: 'Hand', value}), HAND_RESTORE_DELAY)
}

function toggleHand() {
    if (readonly) {
        execCommand('removeAllSelected')
        return
    }
    execCommand('Hand')
    hand.value = !hand.value
}

function exportImage(type: 'png' | 'pdf', name = '') {
    const root = model.value['root'] as {data?: {text?: string}} | undefined
    post({action: 'export', type, name: name || root?.data?.text || $L('无标题')})
}

watch(model, value => {
    if (!loading.value && JSON.stringify(value) !== synced) {
        sendContent()
    }
})
watch(zoom, value => execCommand('Zoom', value))
watch(themeName, theme => !loading.value && post({action: 'setTheme', theme}))

defineExpose({exportImage})
</script>

<template>
    <div class="relative size-full">
        <FileFrame ref="frame" :src @message="onMessage" />
        <div v-if="loading" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
        <div class="absolute bottom-5 left-5 z-10 flex h-9 items-center rounded-md bg-surface px-1.5 text-[18px] text-text-2 shadow-md">
            <DooPopover trigger="hover" placement="top">
                <button type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" :aria-label="$L('缩放')"><DooIcon :icon="ZoomIn" /></button>
                <template #content>
                    <div class="flex w-56 items-center gap-2.5 px-3 py-2">
                        <DooSlider v-model="zoom" class="flex-1" :min="10" :max="300" />
                        <span class="w-10 shrink-0 text-right text-[12px] text-text-2 tabular-nums">{{ zoom }}%</span>
                    </div>
                </template>
            </DooPopover>
            <template v-if="!readonly">
                <DooPopover trigger="hover" placement="top">
                    <button type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" :aria-label="$L('图形')"><DooIcon :icon="Shapes" /></button>
                    <template #content>
                        <ul class="px-3 py-1">
                            <li v-for="(template, index) in TEMPLATES" :key="template">
                                <button
                                    type="button"
                                    class="block h-7.5 w-7.5 cursor-pointer bg-no-repeat"
                                    :style="{backgroundImage: `url(${templateSprite})`, backgroundSize: '300px 24px', backgroundPosition: `${-30 * index}px 3px`}"
                                    :aria-label="template"
                                    @click="execCommand('template', template)"
                                />
                            </li>
                        </ul>
                    </template>
                </DooPopover>
                <DooPopover trigger="hover" placement="top">
                    <button type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" :aria-label="$L('样式')"><DooIcon :icon="Palette" /></button>
                    <template #content>
                        <ul class="px-3 py-1 text-[14px] text-text">
                            <li v-for="[theme, label] in THEMES" :key="theme" class="cursor-pointer py-2 hover:text-link" @click="execCommand('theme', theme)">{{ label }}</li>
                        </ul>
                    </template>
                </DooPopover>
            </template>
            <DooPopover trigger="hover" placement="top">
                <button type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" :aria-label="$L('折叠')"><DooIcon :icon="ListCollapse" /></button>
                <template #content>
                    <ul class="px-3 py-1 text-[14px] text-text">
                        <li v-for="[level, label] in LEVELS" :key="level" class="cursor-pointer py-2 hover:text-link" @click="execCommand('ExpandToLevel', level)">{{ label }}</li>
                    </ul>
                </template>
            </DooPopover>
            <button v-tooltip="$L('居中')" type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" @click="execCommand('goCenter')">
                <DooIcon :icon="LocateFixed" />
            </button>
            <button v-tooltip="$L('移动')" type="button" class="flex size-8 cursor-pointer items-center justify-center hover:text-text" :class="{'text-info-text': hand}" @click="toggleHand">
                <DooIcon :icon="Hand" />
            </button>
        </div>
    </div>
</template>
