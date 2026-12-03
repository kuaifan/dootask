<script setup lang="ts">
/**
 * 抽屉：从右侧滑出的大面板（工作报告、所有项目、团队管理等），登记到浮层栈
 *
 * <DooDrawer v-model:open="show" :size="1200">
 *     <template #title>{{$L('所有项目')}}</template>
 *     ...
 * </DooDrawer>
 *
 * - size：数字 ≤ 100 按百分比，否则按像素；左边缘可拖动改宽度（不小于 minSize），关闭后恢复
 * - 窗口宽度 < 768 时铺满全屏（从底部移入），不要遮罩、不能拖动
 * - 横屏时最宽到窗口宽度减 80px，左边留出能看到底下页面的一条
 * - placement="bottom"：从底部弹出、铺满宽度，size 改为高度、顶边拖动；顶部留 40px 露出底下页面（关闭按钮在这条里），
 *   始终有遮罩；窗口宽度 < 768 时高度铺满、不能拖动
 * - 点遮罩不关；Esc、返回手势、右上角关闭按钮关闭（经过 beforeClose）
 * - 内容只在打开时渲染（关闭动画播完后销毁）；内容超出时整体滚动（自己管滚动的内容用 h-full 撑满）
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useMediaQuery, useWindowSize} from '@vueuse/core'
import {DialogContent, DialogPortal, DialogRoot, DialogTitle} from 'reka-ui'
import DooResizeLine from './DooResizeLine.vue'
import {useLayer} from './layer/stack'
import {$L} from '@/i18n'

const {placement = 'right', size = 100, minSize = 300, resize = true, beforeClose} = defineProps<{
    placement?: 'right' | 'bottom'
    size?: number
    minSize?: number
    resize?: boolean
    /** 关闭前调用：返回 false 或 Promise 失败 / 返回 false 时不关 */
    beforeClose?: () => boolean | void | Promise<boolean | void>
}>()

const open = defineModel<boolean>('open', {default: false})

defineSlots<{
    default?(): unknown
    title?(): unknown
    /** 标题栏右侧（关闭按钮左边） */
    more?(): unknown
}>()

const fullscreen = useMediaQuery('(width < 768px)')
const windowSize = useWindowSize()
/** 横屏（与主框架同一规则：宽比高多出 50 以上） */
const landscape = computed(() => windowSize.width.value - windowSize.height.value > 50)
const bottom = computed(() => placement === 'bottom')
const body = useTemplateRef<HTMLElement>('body')
/** 右侧是宽度，底部是高度 */
const current = ref(size)
const resizing = ref(false)

watch(open, value => {
    if (value) {
        current.value = size
    }
})

const masked = computed(() => bottom.value || !fullscreen.value)
const {zIndex, onEscape} = useLayer(open, () => ({mask: masked.value, onBack: close}))

const bodyStyle = computed(() => {
    const value = current.value <= 100 ? `${current.value}%` : `${current.value}px`
    if (bottom.value) {
        return {height: fullscreen.value ? '100%' : value}
    }
    if (fullscreen.value) {
        return undefined
    }
    return {
        width: value,
        maxWidth: landscape.value ? 'calc(100% - 80px)' : '100%',
    }
})

/** 百分比尺寸开始拖动前先换算成像素，返回给拖动条当起始尺寸 */
function toPixels() {
    if (current.value <= 100 && body.value) {
        current.value = bottom.value ? body.value.clientHeight : body.value.clientWidth
    }
    return current.value
}

/** 不让组件库把焦点放到关闭按钮上（会显示焦点环），改为聚焦面板；内容已自己拿到焦点时不抢 */
function onOpenAutoFocus(event: Event) {
    event.preventDefault()
    requestAnimationFrame(() => {
        if (body.value && !body.value.contains(document.activeElement)) {
            body.value.focus({preventScroll: true})
        }
    })
}

async function close() {
    if (!open.value) {
        return
    }
    try {
        if (await beforeClose?.() === false) {
            return
        }
    } catch {
        return
    }
    open.value = false
}

defineExpose({close})
</script>

<template>
    <DialogRoot :open="open">
        <DialogPortal>
            <DialogContent
                class="group/drawer pointer-events-none fixed inset-0 flex items-end justify-end outline-none data-[state=closed]:animate-modal-hold-out data-[state=open]:animate-modal-hold-in"
                :style="{zIndex}"
                :disable-outside-pointer-events="masked"
                :aria-describedby="undefined"
                @escape-key-down="onEscape"
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
                @open-auto-focus="onOpenAutoFocus"
            >
                <div
                    ref="body"
                    tabindex="-1"
                    class="pointer-events-auto relative flex max-h-full flex-col outline-none"
                    :class="[
                        bottom
                            ? 'w-full pt-[calc(40px+var(--layer-top))] group-data-[state=closed]/drawer:animate-drawer-bottom-out group-data-[state=open]/drawer:animate-drawer-bottom-in'
                            : fullscreen
                                ? 'h-full w-full bg-surface group-data-[state=closed]/drawer:animate-drawer-bottom-out group-data-[state=open]/drawer:animate-drawer-bottom-in'
                                : 'h-full bg-surface group-data-[state=closed]/drawer:animate-drawer-right-out group-data-[state=open]/drawer:animate-drawer-right-in',
                        resizing && 'select-none',
                    ]"
                    :style="bodyStyle"
                >
                    <button
                        type="button"
                        class="group/close absolute z-2 mt-(--layer-top) flex size-10 cursor-pointer items-center justify-center"
                        :class="bottom ? 'top-0 right-0 text-on-accent' : fullscreen ? 'top-2 right-2 text-text-2' : 'top-3 right-3 text-text-2'"
                        :aria-label="$L('关闭')"
                        @click.stop="close"
                    >
                        <!-- 底部弹出时按钮在遮罩上：亮色主题遮罩偏浅，白色图标不降透明度才看得清 -->
                        <svg
                            class="size-6 transition-[rotate,opacity] duration-300 group-hover/close:-rotate-90 group-hover/close:opacity-100"
                            :class="!bottom && 'opacity-80'"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 26 26"
                        ><path d="M8.28596 6.51819C7.7978 6.03003 7.00634 6.03003 6.51819 6.51819C6.03003 7.00634 6.03003 7.7978 6.51819 8.28596L11.2322 13L6.51819 17.714C6.03003 18.2022 6.03003 18.9937 6.51819 19.4818C7.00634 19.97 7.7978 19.97 8.28596 19.4818L13 14.7678L17.714 19.4818C18.2022 19.97 18.9937 19.97 19.4818 19.4818C19.97 18.9937 19.97 18.2022 19.4818 17.714L14.7678 13L19.4818 8.28596C19.97 7.7978 19.97 7.00634 19.4818 6.51819C18.9937 6.03003 18.2022 6.03003 17.714 6.51819L13 11.2322L8.28596 6.51819Z" fill="currentColor" /></svg>
                    </button>
                    <DooResizeLine
                        v-if="resize && !fullscreen"
                        v-model="current"
                        :class="bottom ? 'absolute inset-x-0 top-[calc(40px+var(--layer-top))] z-2 h-[5px]' : 'absolute inset-y-0 left-0 z-2 w-[5px]'"
                        :direction="bottom ? 'vertical' : 'horizontal'"
                        :min="minSize"
                        :max="bottom ? windowSize.height.value : 0"
                        reverse
                        :before-resize="toPixels"
                        @resizing="resizing = $event"
                    />
                    <div
                        class="relative z-1 flex min-h-0 flex-1 cursor-default flex-col overflow-hidden pb-(--safe-bottom)"
                        :class="bottom ? 'rounded-t-2xl bg-surface' : 'pt-(--layer-top)'"
                    >
                        <div
                            v-if="$slots.title || $slots.more"
                            class="box-content flex min-h-10 shrink-0 items-center justify-between gap-3 pl-[30px]"
                            :class="bottom ? 'py-3 pr-[30px]' : fullscreen ? 'py-2 pr-12' : 'py-3 pr-[52px]'"
                        >
                            <DialogTitle class="min-w-0 flex-1 truncate text-[20px] font-medium text-text">
                                <slot name="title" />
                            </DialogTitle>
                            <div class="mx-2 shrink-0">
                                <slot name="more" />
                            </div>
                        </div>
                        <DialogTitle v-else class="sr-only" />
                        <div class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
                            <slot />
                        </div>
                    </div>
                </div>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
