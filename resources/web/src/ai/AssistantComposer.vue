<script setup lang="ts">
/**
 * AI 助手输入区
 * - 当前页面标签（浮窗对话发送时附带）：图标按类型，点 × 不带；不带时留一个虚线标签，点它重新带上
 * - 图片：最多 5 张，选择 / 粘贴 / 拖放（拖放由窗口转给 addImages），压缩后显示缩略图，可移除
 * - 多行输入（1～6 行，最多 2000 字）：回车发送，Shift+回车换行（输入法选词中不触发）
 * - 输入历史：光标在第一行按 ↑ 翻上一条（先记下正在写的内容），在最后一行按 ↓ 翻回
 * - 模型选择（按服务商分组；和 AI 助手的私聊时胶囊写「模型 · 权限」，弹窗分「模型 | 权限」两页，见 ModelModePanel.vue）、发送 / 停止（回复进行中）
 */
import {nextTick, ref, useTemplateRef, type Component} from 'vue'
import {ArrowUp, ChevronDown, Clipboard, FileText, Folder, Image as ImageIcon, LocateFixed, MessageSquare, Plus, Square, SquareCheckBig, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {aiInputHistory} from '@/storage/input-history'
import DooIcon from '@/ui/DooIcon.vue'
import DooInput from '@/ui/DooInput.vue'
import DooPopover from '@/ui/DooPopover.vue'
import {toast} from '@/ui/toast'
import {compressImage, MAX_IMAGES} from './images'
import type {ModePicker} from './ai-mode'
import type {ModelPicker} from './models'
import ModelModeLabel from './ModelModeLabel.vue'
import ModelModePanel from './ModelModePanel.vue'
import type {PageContextType} from './page-context'

export interface ComposerContext {
    label: string
    type: PageContextType
}

/** 标签图标按类型（与 App 原生 AiComposer 的 CONTEXT_ICONS 一致） */
const CONTEXT_ICONS: Record<PageContextType, Component> = {
    task: SquareCheckBig,
    dialog: MessageSquare,
    project: Folder,
    file: FileText,
    report: Clipboard,
    page: LocateFixed,
}

const {models, mode, placeholder, busy, sending, context = null, chat = false, safeBottom = false, spaced = false} = defineProps<{
    /** 模型选择 */
    models: ModelPicker
    /** 权限选择（只有和 AI 助手的私聊有） */
    mode?: ModePicker
    placeholder: string
    /** 回复进行中（显示停止） */
    busy: boolean
    /** 正在提交（按钮转圈） */
    sending: boolean
    /** 当前页面 */
    context?: ComposerContext | null
    /** 浮窗（大窗口）：输入区铺底色、边距收窄；弹窗（小窗口）：边距与标题对齐 */
    chat?: boolean
    /** 贴着屏幕底部：输入区底色延伸进底部安全区 */
    safeBottom?: boolean
    /** 小窗口已有消息：和上方消息拉开距离 */
    spaced?: boolean
}>()

const text = defineModel<string>({default: ''})
/** 待发送图片（压缩后的 dataURL） */
const images = defineModel<string[]>('images', {default: () => []})
/** 发送时附带当前页面 */
const contextAttached = defineModel<boolean>('contextAttached', {default: true})

const emit = defineEmits<{
    send: []
    stop: []
}>()

const input = useTemplateRef<InstanceType<typeof DooInput>>('input')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const history = aiInputHistory.cursor()

// ==================== 图片 ====================

async function addImages(files: readonly File[]) {
    const list = files.filter(file => file.type.startsWith('image/'))
    if (list.length === 0) {
        return
    }
    const slots = MAX_IMAGES - images.value.length
    if (slots <= 0 || list.length > slots) {
        toast.warning($L('最多上传(*)张图片', MAX_IMAGES))
    }
    for (const file of list.slice(0, Math.max(0, slots))) {
        try {
            const image = await compressImage(file)
            images.value = [...images.value, image].slice(0, MAX_IMAGES)
        } catch (error) {
            console.warn('[AIAssistant] compress image', error)
        }
    }
}

function removeImage(index: number) {
    images.value = images.value.filter((_, i) => i !== index)
}

function onFileChange(event: Event) {
    const target = event.target as HTMLInputElement
    void addImages(Array.from(target.files ?? []))
    target.value = ''
}

function onPaste(event: ClipboardEvent) {
    const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'))
    if (files.length > 0) {
        event.preventDefault()
        void addImages(files)
    }
}

// ==================== 输入 ====================

function onEnter(event: KeyboardEvent) {
    if (event.shiftKey) {
        return
    }
    event.preventDefault()
    emit('send')
}

function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return
    }
    const el = event.target as HTMLTextAreaElement
    const {selectionStart: start, selectionEnd: end, value} = el
    if (start !== end) {
        return
    }
    const up = event.key === 'ArrowUp'
    // 光标在第一行才翻上一条，在最后一行才翻回
    if (up ? value.slice(0, start).includes('\n') : value.slice(start).includes('\n')) {
        return
    }
    const next = up ? history.up(text.value) : history.down()
    if (next === null) {
        return
    }
    event.preventDefault()
    text.value = next
    void nextTick(() => {
        const position = up ? 0 : next.length
        el.setSelectionRange(position, position)
    })
}

/** 发送成功后：记入历史，清空输入和图片 */
function sent(content: string) {
    aiInputHistory.push(content)
    history.reset()
    text.value = ''
    images.value = []
}

// ==================== 模型 ====================

const modelsOpen = ref(false)

defineExpose({
    focus: () => input.value?.focus({cursor: 'end', preventScroll: true}),
    addImages,
    sent,
})
</script>

<template>
    <div class="flex shrink-0 flex-col">
        <!-- 当前页面标签：在输入区底色上方 -->
        <div v-if="context" class="flex shrink-0 px-3 pb-2">
            <span
                v-if="contextAttached"
                class="inline-flex h-6 max-w-[min(100%,280px)] items-center gap-1 rounded-full border border-transparent bg-fill pr-1.5 pl-2 text-xs text-text-2 cursor-default"
                :title="`${$L('发送时附带当前页面')}\n${context.label}`"
            >
                <DooIcon :icon="CONTEXT_ICONS[context.type]" class="shrink-0 text-primary" />
                <span class="truncate">{{ context.label }}</span>
                <button
                    type="button"
                    class="flex shrink-0 cursor-pointer items-center text-[14px] text-text-3 hover:text-text"
                    :aria-label="$L('移除')"
                    @click="contextAttached = false"
                >
                    <DooIcon :icon="X" />
                </button>
            </span>
            <button
                v-else
                type="button"
                class="inline-flex h-6 max-w-[min(100%,280px)] cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-2 text-xs text-text-3 transition-colors hover:border-border-hover hover:text-text-2"
                :title="`${$L('附带当前页面')}\n${context.label}`"
                @click="contextAttached = true"
            >
                <DooIcon :icon="Plus" class="shrink-0" />
                <span class="truncate">{{ context.label }}</span>
            </button>
        </div>
        <div class="flex flex-col gap-3" :class="chat ? ['bg-surface-2 p-3', safeBottom && 'pb-[calc(var(--safe-bottom)+12px)]'] : ['px-5 pb-5', spaced ? 'pt-3.5' : 'pt-1']">
            <div v-if="images.length" class="-mt-1 flex flex-wrap gap-2 rounded-lg bg-fill-hover p-2">
                <div v-for="(image, index) in images" :key="index" class="group/image relative size-15 overflow-hidden rounded-md">
                    <img :src="image" alt="" class="size-full object-cover">
                    <button
                        type="button"
                        class="absolute top-0.5 right-0.5 flex size-4.5 cursor-pointer items-center justify-center rounded-full bg-media-scrim text-[12px] text-on-accent opacity-0 transition-opacity group-hover/image:opacity-100 pointer-coarse:opacity-100"
                        :aria-label="$L('移除')"
                        @click="removeImage(index)"
                    >
                        <DooIcon :icon="X" />
                    </button>
                </div>
            </div>
            <DooInput
                ref="input"
                v-model="text"
                type="textarea"
                plain
                :autosize="{minRows: 1, maxRows: 6}"
                :maxlength="2000"
                :placeholder="placeholder"
                class="px-1 leading-5.5 [--input-font:14px] touch:[--input-font:15px]"
                @enter="onEnter"
                @keydown="onKeydown"
                @paste="onPaste"
            />
            <!-- 胶囊有底色，离输入框比纯文字时多留一点 -->
            <div class="mt-1 flex items-center gap-3">
                <!-- 模型选择：灰底胶囊，和右侧按钮同高，宽度随模型名 -->
                <DooPopover v-model:open="modelsOpen" placement="top-start" class="min-w-0">
                    <button
                        type="button"
                        class="flex h-7 max-w-60 min-w-0 cursor-pointer items-center gap-1 rounded-full bg-fill pr-2 pl-3 text-[13px] text-text-2 transition-colors hover:bg-fill-hover hover:text-text"
                    >
                        <ModelModeLabel :model="models.selected?.label || (models.loading ? $L('加载中...') : $L('选择模型'))" :mode="mode?.current" />
                        <DooIcon :icon="ChevronDown" class="shrink-0 text-text-3" />
                    </button>
                    <template #content>
                        <ModelModePanel :models="models" :mode="mode" :name="$L('AI 助手')" @done="modelsOpen = false" />
                    </template>
                </DooPopover>
                <span class="flex-1" />
                <div class="flex items-center gap-2">
                    <button
                        type="button"
                        class="flex size-8 cursor-pointer items-center justify-center rounded-full text-[18px] text-text-2 transition-colors hover:bg-fill hover:text-text"
                        :aria-label="$L('上传图片')"
                        :title="$L('上传图片')"
                        @click="fileInput?.click()"
                    >
                        <DooIcon :icon="ImageIcon" />
                    </button>
                    <input ref="fileInput" type="file" accept="image/*" multiple class="hidden" @change="onFileChange">
                    <button
                        v-if="busy"
                        type="button"
                        class="flex size-8 cursor-pointer items-center justify-center rounded-full bg-primary text-on-accent transition-colors hover:bg-primary-hover"
                        :aria-label="$L('停止')"
                        :title="$L('停止')"
                        @click="emit('stop')"
                    >
                        <DooIcon :icon="Square" class="text-xs" fill />
                    </button>
                    <button
                        v-else
                        type="button"
                        class="flex size-8 cursor-pointer items-center justify-center rounded-full bg-primary text-[18px] text-on-accent transition-colors hover:bg-primary-hover disabled:cursor-default disabled:opacity-50"
                        :disabled="sending"
                        :aria-label="$L('发送')"
                        @click="emit('send')"
                    >
                        <DooIcon :icon="ArrowUp" />
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>
