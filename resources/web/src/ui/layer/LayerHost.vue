<script setup lang="ts">
/**
 * 浮层的公共出口，在 App.vue 挂一次：共用遮罩、对话框、通用菜单、轻提示与通知
 * - 遮罩与最上面那个带遮罩的层同一个 z-index、排在它前面（弹窗挂在 body 末尾），第一层打开时淡入、最后一层关闭时淡出，中间只换位置
 * - 有遮罩时页面不能滚动
 * - 底部面板跟手下拉时直接改遮罩的不透明度（maskElement），换了一层带遮罩的层就恢复
 * - 轻提示与通知层级固定在最高；离场时淡出缩小并脱离排版，其余的平移补位（只动 transform / opacity，不动高度）
 * - 宽屏：轻提示上方居中，通知右上角；窄屏：通知为顶部通栏，轻提示排在通知下面，同一列补位、互不遮挡
 * - 触屏可上滑关闭（跟手期间暂停计时），所以触屏下通知不显示关闭按钮
 */
import {computed, ref, watch, watchEffect} from 'vue'
import {useScrollLock} from '@vueuse/core'
import DialogLayer from './DialogLayer.vue'
import MenuHost from './MenuHost.vue'
import NoticeCard from './NoticeCard.vue'
import SwipeUp from './SwipeUp.vue'
import ToastCard from './ToastCard.vue'
import {dialogs, removeDialog} from '../dialog'
import {closeToast, pauseToast, resumeToast, toastState, type NoticeItem, type ToastItem} from '../toast'
import {MASK_RESTORE, maskElement, maskLayer, masked} from './stack'
import {useNarrow} from '../viewport'

const narrow = useNarrow()

// 最后一层关闭后遮罩淡出期间保持原来的层级
const maskZIndex = ref(0)
watchEffect(() => {
    if (maskLayer.value) {
        maskZIndex.value = maskLayer.value.zIndex
    }
})

// 拖动关闭的那层走了、下面还有带遮罩的层时，遮罩恢复不透明
watch(maskLayer, layer => {
    const el = maskElement.value
    if (layer && el?.style.opacity) {
        el.style.transition = MASK_RESTORE
        el.style.opacity = ''
    }
})

function setMaskElement(el: unknown) {
    maskElement.value = el as HTMLElement | null
}

const scrollLock = useScrollLock(document.body)
watchEffect(() => {
    scrollLock.value = masked.value
})

// 窄屏通知与轻提示排在同一列（通知在上），放进同一个列表才能互相补位
const entries = computed(() => [
    ...toastState.notices.map(item => ({notice: item as NoticeItem})),
    ...toastState.toasts.map(item => ({toast: item as ToastItem})),
] as ({notice: NoticeItem, toast?: undefined} | {toast: ToastItem, notice?: undefined})[])

// 离场的项脱离排版、停在原位，其余项通过 move 过渡平移补位
function detach(node: Element) {
    const el = node as HTMLElement
    Object.assign(el.style, {position: 'absolute', top: `${el.offsetTop}px`, left: `${el.offsetLeft}px`, width: `${el.offsetWidth}px`})
}

const listTransition = {
    enterActiveClass: 'transition-[opacity,translate,scale] duration-[220ms] ease-out',
    leaveActiveClass: 'pointer-events-none transition-[opacity,translate,scale] duration-200 ease-in',
    leaveToClass: '-translate-y-1.5 scale-96 opacity-0',
    moveClass: 'transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
}
</script>

<template>
    <Transition
        enter-active-class="transition-opacity duration-200"
        leave-active-class="transition-opacity duration-200"
        enter-from-class="opacity-0"
        leave-to-class="opacity-0"
    >
        <div v-if="masked" class="fixed inset-0" :style="{zIndex: maskZIndex}">
            <div :ref="setMaskElement" class="size-full bg-mask" />
        </div>
    </Transition>

    <DialogLayer v-for="item in dialogs" :key="item.id" :item="item" @removed="removeDialog(item.id)" />

    <MenuHost />

    <TransitionGroup
        v-if="narrow"
        tag="div"
        class="pointer-events-none fixed top-[calc(8px+var(--layer-top))] right-2 left-2 z-1000001 flex flex-col items-center"
        v-bind="listTransition"
        enter-from-class="-translate-y-3 opacity-0"
        @before-leave="detach"
    >
        <div v-for="entry in entries" :key="(entry.notice ?? entry.toast).id" class="pointer-events-auto mb-2 max-w-full" :class="entry.notice && 'self-stretch'">
            <SwipeUp @dismiss="closeToast((entry.notice ?? entry.toast).id)" @hold="pauseToast((entry.notice ?? entry.toast).id)" @release="resumeToast((entry.notice ?? entry.toast).id)">
                <NoticeCard v-if="entry.notice" :item="entry.notice" narrow />
                <ToastCard v-else :item="entry.toast" />
            </SwipeUp>
        </div>
    </TransitionGroup>

    <template v-else>
        <TransitionGroup
            tag="div"
            class="pointer-events-none fixed top-[calc(16px+var(--layer-top))] right-4 z-1000000 flex w-[340px] flex-col"
            v-bind="listTransition"
            enter-from-class="translate-x-6 opacity-0"
            @before-leave="detach"
        >
            <div v-for="item in toastState.notices" :key="item.id" class="pointer-events-auto mb-2.5 max-w-full">
                <SwipeUp @dismiss="closeToast(item.id)" @hold="pauseToast(item.id)" @release="resumeToast(item.id)">
                    <NoticeCard :item="item" :narrow="false" />
                </SwipeUp>
            </div>
        </TransitionGroup>

        <TransitionGroup
            tag="div"
            class="pointer-events-none fixed top-[calc(16px+var(--layer-top))] right-4 left-4 z-1000001 flex flex-col items-center"
            v-bind="listTransition"
            enter-from-class="-translate-y-3 opacity-0"
            @before-leave="detach"
        >
            <div v-for="item in toastState.toasts" :key="item.id" class="pointer-events-auto mb-2.5 max-w-full wide:max-w-[520px]">
                <SwipeUp @dismiss="closeToast(item.id)" @hold="pauseToast(item.id)" @release="resumeToast(item.id)">
                    <ToastCard :item="item" />
                </SwipeUp>
            </div>
        </TransitionGroup>
    </template>
</template>
