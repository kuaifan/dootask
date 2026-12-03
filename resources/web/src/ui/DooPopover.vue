<script setup lang="ts">
/**
 * 气泡框：点击（默认）/ 悬停 / 手动（v-model:open）打开，内容放在 #content，打开时渲染、关闭后销毁；不带箭头
 *
 * <DooPopover placement="bottom-start" :width="280">
 *     <DooButton>{{$L('筛选')}}</DooButton>
 *     <template #content>...</template>
 * </DooPopover>
 *
 * <DooPopover confirm danger :title="$L('确定要删除吗？')" @confirm="remove(item)">
 *     <DooButton type="text">{{$L('删除')}}</DooButton>
 * </DooPopover>
 *
 * - 触屏上没有悬停，悬停触发改为点击开关
 * - openAt(target) 在指定位置弹出：页面元素，或 {x, y, width, height} 一块区域
 * - 确认模式：标题 + 可选说明（desc 或 #desc）+ 取消 / 确定，danger 时红色；@confirm 的返回值按 dialog 的 onOk 规则处理
 *   App 里与触屏窄屏上不弹气泡（小气泡不好点），改用 dialog.confirm
 * - 文字由调用方翻译好再传入
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot} from 'reka-ui'
import {CircleAlert} from 'lucide-vue-next'
import DooButton from './DooButton.vue'
import DooIcon from './DooIcon.vue'
import {dialog, waitOk, type OkResult} from './dialog'
import {useDismissOnIframeFocus} from './iframe-dismiss'
import {useLayer} from './layer/stack'
import {anchorReference, COLLISION_PADDING, hostZIndex, POINT_OFFSET, POPPER_OFFSET, pointReference, splitPlacement, type Placement, type PointTarget} from './popper'
import {useNarrow, useTouch} from './viewport'
import {isApp} from '@/platform/env'
import {$L} from '@/i18n'

// 悬停触发：移出后多久关（留时间移进气泡）
const HOVER_CLOSE_DELAY = 150

const {trigger = 'click', placement = 'bottom', openDelay = 100, ...props} = defineProps<{
    /** manual：只认 v-model:open，点外面、Esc 只把 open 改成 false */
    trigger?: 'click' | 'hover' | 'manual'
    placement?: Placement
    /** 外框：气泡摆在这个元素外面（上下方向时贴它的上 / 下沿，左右对齐仍跟触发元素） */
    anchor?: HTMLElement
    /** 与触发元素（有 anchor 时为外框）的间距，默认 6 */
    offset?: number
    /** 悬停触发：移入后多久打开（ms） */
    openDelay?: number
    disabled?: boolean
    /** 触发元素独占一行（默认行内），如整行右键的列表项 */
    block?: boolean
    /** 数字为 px */
    width?: number | string
    confirm?: boolean
    title?: string
    desc?: string
    danger?: boolean
    okText?: string
    cancelText?: string
    /** 确认模式：点确定时调用，返回值规则同 dialog 的 onOk */
    onConfirm?: () => OkResult
}>()

defineOptions({inheritAttrs: false})

const open = defineModel<boolean>('open', {default: false})

defineSlots<{
    default?(): unknown
    content?(): unknown
    desc?(): unknown
}>()

const narrow = useNarrow()
const touch = useTouch()
const reference = useTemplateRef<InstanceType<typeof PopoverAnchor>>('reference')
const okButton = useTemplateRef<InstanceType<typeof DooButton>>('okButton')
const confirming = ref(false)
const pointAt = ref<PointTarget>()
const zIndex = ref(0)
let pointerType = ''
let hoverTimer: ReturnType<typeof setTimeout> | undefined

const referenceElement = computed(() => reference.value?.$el as HTMLElement | undefined)
const position = computed(() => splitPlacement(placement))
const sideOffset = computed(() => props.offset ?? (pointAt.value ? POINT_OFFSET : POPPER_OFFSET))
const contentReference = computed(() => {
    if (pointAt.value) {
        return pointReference(pointAt.value)
    }
    if (props.anchor && referenceElement.value) {
        return anchorReference(referenceElement.value, props.anchor, position.value.side)
    }
    return undefined
})
const contentStyle = computed(() => ({
    zIndex: zIndex.value,
    width: typeof props.width === 'number' ? `${props.width}px` : props.width,
}))

const {zIndex: layerZIndex} = useLayer(open, {onBack: hide})
watch(open, value => {
    if (value) {
        zIndex.value = Math.max(layerZIndex.value, hostZIndex(referenceElement.value) + 1)
    }
}, {immediate: true})

// 确认改用对话框：App 里，或触屏窄屏
const confirmByDialog = computed(() => props.confirm && (isApp || (touch.value && narrow.value)))

function show() {
    clearTimeout(hoverTimer)
    if (props.disabled || open.value) {
        return
    }
    if (confirmByDialog.value) {
        void dialog.confirm({
            title: props.title,
            content: props.desc,
            okType: props.danger ? 'danger' : 'primary',
            okText: props.okText,
            cancelText: props.cancelText,
            onOk: props.onConfirm,
        })
        return
    }
    open.value = true
}

function hide() {
    clearTimeout(hoverTimer)
    if (!confirming.value) {
        open.value = false
    }
}

function openAt(target: PointTarget) {
    pointAt.value = target
    show()
}

useDismissOnIframeFocus(open, hide)

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
}

function onClick() {
    // 悬停触发在触屏上改为点击开关
    if (trigger === 'click' || (trigger === 'hover' && pointerType && pointerType !== 'mouse')) {
        pointAt.value = undefined
        if (open.value) {
            hide()
        } else {
            show()
        }
    }
}

function onPointerEnter(event: PointerEvent) {
    if (trigger !== 'hover' || event.pointerType !== 'mouse') {
        return
    }
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(() => {
        pointAt.value = undefined
        show()
    }, openDelay)
}

function onPointerLeave(event: PointerEvent) {
    if (trigger !== 'hover' || event.pointerType === 'touch') {
        return
    }
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(hide, HOVER_CLOSE_DELAY)
}

function onContentPointerEnter() {
    if (trigger === 'hover') {
        clearTimeout(hoverTimer)
    }
}

// 点在触发元素上交给它自己的点击开关，不当作点外面
function onInteractOutside(event: Event) {
    const target = event.target as Node | null
    if (target && referenceElement.value?.contains(target)) {
        event.preventDefault()
    }
}

function onOpenAutoFocus(event: Event) {
    event.preventDefault()
    if (props.confirm) {
        void nextTick(() => (okButton.value?.$el as HTMLElement | undefined)?.focus({preventScroll: true}))
    }
}

async function onConfirmClick() {
    confirming.value = true
    try {
        await waitOk(props.onConfirm?.())
        confirming.value = false
        hide()
    } catch {
        confirming.value = false
    }
}

defineExpose({
    open: show,
    close: hide,
    openAt,
})
</script>

<template>
    <PopoverRoot :open="open" @update:open="value => value ? show() : hide()">
        <PopoverAnchor
            ref="reference"
            v-bind="$attrs"
            :class="block ? 'block' : 'inline-block'"
            @pointerdown="onPointerDown"
            @click="onClick"
            @pointerenter="onPointerEnter"
            @pointerleave="onPointerLeave"
        >
            <slot />
        </PopoverAnchor>
        <PopoverPortal>
            <PopoverContent
                class="doo-popper rounded-[12px] bg-surface-overlay shadow-md outline-none"
                :class="confirm && 'w-[264px]'"
                :style="contentStyle"
                :reference="contentReference"
                :side="position.side"
                :align="position.align"
                :side-offset="sideOffset"
                :collision-padding="COLLISION_PADDING"
                hide-when-detached
                @interact-outside="onInteractOutside"
                @open-auto-focus="onOpenAutoFocus"
                @close-auto-focus.prevent
                @pointerenter="onContentPointerEnter"
                @pointerleave="onPointerLeave"
            >
                <div v-if="confirm" class="px-4 pt-3.5 pb-3">
                    <div class="flex gap-2">
                        <DooIcon :icon="CircleAlert" class="mt-px text-[18px]" :class="danger ? 'text-danger-text' : 'text-warning-text'" />
                        <div class="min-w-0 flex-1">
                            <div class="text-[14px] leading-5 font-medium text-text">{{ title }}</div>
                            <div v-if="desc || $slots.desc" class="mt-1 text-[13px] leading-[19px] text-text-2"><slot name="desc">{{ desc }}</slot></div>
                        </div>
                    </div>
                    <div class="mt-3 flex justify-end gap-2">
                        <DooButton size="small" circle :disabled="confirming" @click="hide">{{ cancelText || $L('取消') }}</DooButton>
                        <DooButton ref="okButton" size="small" circle :type="danger ? 'danger' : 'primary'" :loading="confirming" @click="onConfirmClick">{{ okText || $L('确定') }}</DooButton>
                    </div>
                </div>
                <slot v-else name="content" />
            </PopoverContent>
        </PopoverPortal>
    </PopoverRoot>
</template>
