<script setup lang="ts">
/**
 * 通用弹窗：登记到浮层栈，与 dialog.confirm 等对话框按打开先后叠放、共用一个遮罩
 *
 * <DooModal v-model:open="show" :title="$L('新建项目')" :width="480">
 *     ...
 *     <template #footer>
 *         <DooButton @click="show = false">{{$L('取消')}}</DooButton>
 *         <DooButton type="primary" :loading="saving" @click="save">{{$L('确定')}}</DooButton>
 *     </template>
 * </DooModal>
 *
 * - 默认居中，内容过高时正文滚动（标题与底部固定）；placement="top" 离顶固定，内容变高只往下长（如搜索框）；scroll="modal" 整个弹窗跟着滚动
 * - placement="sheet"：状态栏下方的底部面板（占满宽度、顶部圆角、从下往上滑入，忽略 width，底部安全区由内容自己让出），如 AI 助手的浮窗
 * - 点遮罩默认不关（mask-closable 打开）；closable 为 false 时没有关闭按钮，Esc、返回也关不掉（卡片抖一下）
 * - 全屏时不显示右上角关闭按钮（全屏页在自己的标题栏里放取消 / 返回），Esc 与返回照常关闭
 * - 内容只在打开时渲染（关闭动画播完后销毁）；keep-alive 时第一次打开后一直保留
 * - 底部按钮放 DooButton，按「取消、操作」的顺序写：宽屏靠右一排；窄屏胶囊按钮等分，三个及以上时竖排、取消在最下
 * - bare：内容自己排版（没有关闭按钮、正文没有内边距，正文是纵向 flex），Esc 与返回照常关闭（如搜索框）
 * - class、style 加在卡片上
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useMutationObserver} from '@vueuse/core'
import {DialogContent, DialogPortal, DialogRoot, DialogTitle} from 'reka-ui'
import {X} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import ButtonLook from './ButtonLook.vue'
import type {ButtonLook as Look} from './button'
import {useLayer} from './layer/stack'
import {useNarrow} from './viewport'
import {$L} from '@/i18n'

defineOptions({inheritAttrs: false})

const {width = 520, closable = true, mask = true, placement = 'center', scroll = 'body', restoreFocus = true, ...props} = defineProps<{
    title?: string
    /** 数字：≤ 100 按百分比，否则按像素；字符串原样使用（如 '90vw'） */
    width?: number | string
    closable?: boolean
    mask?: boolean
    maskClosable?: boolean
    fullscreen?: boolean
    placement?: 'center' | 'top' | 'sheet'
    scroll?: 'body' | 'modal'
    /** 关闭前调用：返回 false 或 Promise 失败 / 返回 false 时不关 */
    beforeClose?: () => boolean | void | Promise<boolean | void>
    /** 关闭后是否把焦点还给打开前的触发元素 */
    restoreFocus?: boolean
    keepAlive?: boolean
    bare?: boolean
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    /** 焦点在弹窗内时按回车（不拦截，输入框照常收到） */
    enter: [event: KeyboardEvent]
    /** 内容已显示（每次打开一次），要聚焦内容里的输入框在这里做 */
    opened: []
    /** 关闭动画结束、FocusScope 卸载时触发 */
    closed: []
}>()

defineSlots<{
    default?(): unknown
    header?(): unknown
    footer?(): unknown
}>()

const narrow = useNarrow()
const card = useTemplateRef<HTMLElement>('card')
const footer = useTemplateRef<HTMLElement>('footer')
const shaking = ref(false)
const footerCount = ref(0)
let pressOnWrapper = false
let shakeTimer: ReturnType<typeof setTimeout> | undefined

const {zIndex, raise, onEscape} = useLayer(open, () => ({mask, onBack: back}))

const sheet = computed(() => placement === 'sheet' && !props.fullscreen)

const cardStyle = computed(() => {
    if (props.fullscreen || sheet.value) {
        return undefined
    }
    return {width: typeof width === 'number' ? (width <= 100 ? `${width}%` : `${width}px`) : width}
})

// 底部按钮的样式由弹窗统一：宽屏弹窗按钮；窄屏胶囊，三个及以上时竖排且次要按钮只有文字
const countFooter = () => {
    footerCount.value = footer.value?.childElementCount ?? 0
}
watch(footer, countFooter, {flush: 'post'})
useMutationObserver(footer, countFooter, {childList: true})
const look = computed<Look>(() => {
    if (!narrow.value) {
        return 'modal'
    }
    return footerCount.value >= 3 ? 'narrow-quiet' : 'narrow'
})

/** 关闭（经过 beforeClose） */
async function close() {
    if (!open.value) {
        return
    }
    try {
        if (await props.beforeClose?.() === false) {
            return
        }
    } catch {
        return
    }
    open.value = false
}

// Esc、返回手势、安卓返回键、Cmd+W
function back() {
    if (closable) {
        void close()
    } else {
        shake()
    }
}

function shake() {
    shaking.value = true
    clearTimeout(shakeTimer)
    shakeTimer = setTimeout(() => {
        shaking.value = false
    }, 500)
}

// 按下和松开都在遮罩上才算点遮罩（拖选文字松手在遮罩上不算）
function onWrapperPointerdown(event: PointerEvent) {
    pressOnWrapper = event.target === event.currentTarget
}

function onWrapperClick(event: MouseEvent) {
    if (pressOnWrapper && event.target === event.currentTarget) {
        if (props.maskClosable) {
            void close()
        } else if (!closable) {
            shake()
        }
    }
    pressOnWrapper = false
}

// 焦点移进卡片：免得回车再次触发打开它的按钮（内容自己聚焦了输入框时不动）
function onOpenAutoFocus(event: Event) {
    event.preventDefault()
    requestAnimationFrame(() => {
        emit('opened')
        if (card.value && !card.value.contains(document.activeElement)) {
            card.value.focus({preventScroll: true})
        }
    })
}

function onCloseAutoFocus(event: Event) {
    if (!restoreFocus) {
        event.preventDefault()
    }
    emit('closed')
}

defineExpose({
    close,
    /** 已打开时移到最上层（如再次打开已开着的任务） */
    moveTop: raise,
})
</script>

<template>
    <DialogRoot :open="open" :unmount-on-hide="!keepAlive">
        <DialogPortal>
            <DialogContent
                class="group/modal fixed inset-0 flex outline-none data-[state=closed]:animate-modal-hold-out data-[state=open]:animate-modal-hold-in"
                :class="[
                    fullscreen ? 'p-0' : sheet ? 'px-0 pt-[calc(var(--layer-top)+46px)]' : 'px-4 pt-[calc(var(--layer-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] narrow:px-2.5',
                    scroll === 'modal' && !fullscreen && 'overflow-auto',
                    !mask && 'pointer-events-none',
                ]"
                :style="{zIndex}"
                :disable-outside-pointer-events="mask"
                :aria-describedby="undefined"
                @escape-key-down="onEscape"
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
                @open-auto-focus="onOpenAutoFocus"
                @close-auto-focus="onCloseAutoFocus"
                @pointerdown="onWrapperPointerdown"
                @click="onWrapperClick"
                @keydown.enter="emit('enter', $event)"
            >
                <div
                    ref="card"
                    v-bind="$attrs"
                    tabindex="-1"
                    class="pointer-events-auto relative flex max-w-full flex-col bg-surface shadow-lg outline-none"
                    :class="[
                        fullscreen
                            ? 'size-full rounded-none pt-(--layer-top) pb-(--safe-bottom) group-data-[state=closed]/modal:animate-fade-out group-data-[state=open]/modal:animate-fade-in'
                            : sheet
                                ? 'w-full self-stretch overflow-hidden rounded-t-[18px] group-data-[state=closed]/modal:animate-sheet-out group-data-[state=open]/modal:animate-sheet-in'
                                : 'rounded-[18px] group-data-[state=closed]/modal:animate-modal-wide-out group-data-[state=open]/modal:animate-modal-wide-in narrow:group-data-[state=closed]/modal:animate-modal-narrow-out narrow:group-data-[state=open]/modal:animate-modal-narrow-in',
                        !fullscreen && !sheet && (placement === 'top'
                            ? 'mx-auto mt-[76px] mb-auto max-h-[calc(100%-76px)] [@media(height<=900px)]:mt-[11px] [@media(height<=900px)]:max-h-[calc(100%-11px)]'
                            : 'm-auto'),
                        !fullscreen && !sheet && scroll === 'body' && 'max-h-full',
                        shaking && 'animate-shake!',
                    ]"
                    :style="cardStyle"
                >
                    <button
                        v-if="closable && !fullscreen && !bare"
                        type="button"
                        class="group/close absolute top-3 right-2.5 z-1 flex size-[38px] cursor-pointer items-center justify-center text-[24px] text-text-3 hover:text-text-2"
                        :aria-label="$L('关闭')"
                        @click="close"
                    >
                        <DooIcon :icon="X" :stroke-width="1.5" class="transition-transform duration-200 group-hover/close:-rotate-90" />
                    </button>
                    <div v-if="title || $slots.header" class="shrink-0 px-6 pt-[22px] pb-5">
                        <DialogTitle class="truncate pr-6 text-[18px] leading-5 font-medium text-text">
                            <slot name="header">{{ title }}</slot>
                        </DialogTitle>
                    </div>
                    <DialogTitle v-else class="sr-only" />
                    <div
                        v-if="bare"
                        class="flex min-h-0 flex-auto flex-col overflow-hidden rounded-[inherit] text-[14px] leading-normal"
                    >
                        <slot />
                    </div>
                    <div
                        v-else
                        class="min-h-0 flex-auto px-8 pb-0.5 text-[14px] leading-normal"
                        :class="[
                            title || $slots.header ? 'pt-4' : (closable && !fullscreen ? 'pt-12' : 'pt-4'),
                            scroll === 'modal' && !fullscreen ? 'overflow-visible' : 'overflow-auto overscroll-contain',
                        ]"
                    >
                        <slot />
                    </div>
                    <div
                        v-if="$slots.footer"
                        ref="footer"
                        :class="look === 'modal'
                            ? 'flex shrink-0 justify-end gap-2.5 px-6 pt-5 pb-[22px]'
                            : look === 'narrow'
                                ? 'grid shrink-0 auto-cols-[minmax(0,1fr)] grid-flow-col gap-2.5 px-[22px] pt-5 pb-[22px] *:min-w-0'
                                : 'flex shrink-0 flex-col-reverse gap-1 px-[22px] pt-[18px] pb-3.5'"
                    >
                        <ButtonLook :look><slot name="footer" /></ButtonLook>
                    </div>
                </div>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
