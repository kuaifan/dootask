<script setup lang="ts">
/**
 * 底部弹出面板（窄屏下的下拉选择、日期选择用）：从屏幕底部滑出，带遮罩，登记到浮层栈；点遮罩、Esc、返回手势关闭
 *
 * <DooSheet v-model:open="show" :title="$L('选择成员')">
 *     <template #action><span @click="done">{{$L('完成')}}</span></template>（主色文字）
 *     <template #header><DooInput v-model="key" type="search"/></template>
 *     ...
 * </DooSheet>
 *
 * - 标题栏右侧放 #action（如多选的「完成」），#header 为标题栏下方不随正文滚动的区域（如搜索框），#footer 为底部不随正文滚动的区域
 * - 内容只在打开时渲染（收起动画播完后销毁）
 * - 顶部有拖动条：按住拖动条、标题栏，或正文滚到顶后往下拖，面板跟手下移、遮罩变淡，拖过一段或快速下甩即关闭
 * - 没有标题栏和 #header 时，拖动条那一条浮在正文上（透明底），正文顶部留出同高的空白：静止时位置不变，滚动时从拖动条下面穿过
 */
import {useSlots, useTemplateRef} from 'vue'
import {DialogContent, DialogPortal, DialogRoot, DialogTitle} from 'reka-ui'
import {useLayer} from './layer/stack'
import {useSwipeDismiss} from './swipe'

const props = defineProps<{
    title?: string
}>()

const open = defineModel<boolean>('open', {default: false})

defineSlots<{
    default?(): unknown
    header?(): unknown
    action?(): unknown
    footer?(): unknown
}>()

const slots = useSlots()
// 拖动条浮在正文上：没有标题栏（title / #action）也没有 #header（插槽不是响应式的，每次渲染现算，如下拉菜单进出子菜单时 #header 会变）
const floating = () => !props.title && !slots.action && !slots.header

const {zIndex, setMaskOpacity, onEscape} = useLayer(open, () => ({mask: true, onBack: close}))

function close() {
    open.value = false
}

const panel = useTemplateRef('panel')
useSwipeDismiss(panel, {
    direction: 'down',
    onMove: progress => setMaskOpacity(1 - progress),
    onCancel: () => setMaskOpacity(1, true),
    onDismiss: close,
    handle: el => !!el.closest('[data-sheet-handle]'),
})

// 按下和松开都在遮罩上才算点遮罩
let pressOnWrapper = false

function onWrapperPointerdown(event: PointerEvent) {
    pressOnWrapper = event.target === event.currentTarget
}

function onWrapperClick(event: MouseEvent) {
    if (pressOnWrapper && event.target === event.currentTarget) {
        close()
    }
    pressOnWrapper = false
}
</script>

<template>
    <DialogRoot :open="open">
        <DialogPortal>
            <DialogContent
                class="group/sheet fixed inset-0 flex flex-col justify-end outline-none data-[state=closed]:animate-modal-hold-out data-[state=open]:animate-modal-hold-in"
                :style="{zIndex}"
                :aria-describedby="undefined"
                @escape-key-down="onEscape"
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
                @open-auto-focus.prevent
                @pointerdown="onWrapperPointerdown"
                @click="onWrapperClick"
            >
                <!-- 收起动画从松手的位置接着往下走（transform 由行内样式给起点） -->
                <div
                    ref="panel"
                    class="relative flex max-h-[70vh] flex-col overflow-hidden rounded-t-2xl bg-surface pb-(--safe-bottom) text-text shadow-lg group-data-[state=closed]/sheet:animate-sheet-out group-data-[state=open]/sheet:animate-sheet-in motion-reduce:group-data-[state=closed]/sheet:animate-fade-out motion-reduce:group-data-[state=open]/sheet:animate-fade-in"
                >
                    <div
                        data-sheet-handle
                        class="flex h-5 shrink-0 cursor-grab justify-center pt-2"
                        :class="floating() && 'absolute inset-x-0 top-0 z-1'"
                    >
                        <div class="h-[5px] w-9 rounded-full bg-fill-button-pressed" />
                    </div>
                    <div v-if="title || $slots.action" data-sheet-handle class="flex min-h-11 shrink-0 items-center gap-3 px-5 pb-1">
                        <DialogTitle class="min-w-0 flex-1 truncate text-[16px] font-semibold">{{ title }}</DialogTitle>
                        <div v-if="$slots.action" class="shrink-0 cursor-pointer text-[16px] font-medium text-primary-text active:opacity-60">
                            <slot name="action" />
                        </div>
                    </div>
                    <DialogTitle v-else class="sr-only">{{ title }}</DialogTitle>
                    <slot name="header" />
                    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" :class="floating() && 'pt-5'">
                        <slot />
                    </div>
                    <slot name="footer" />
                </div>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
