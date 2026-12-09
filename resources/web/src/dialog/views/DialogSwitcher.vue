<script setup lang="ts">
/**
 * 聊天浮窗 / 独立窗口「…」菜单顶部的最近会话条（风格同微应用 AppSwitcher）：
 * - 上面一行「最近会话」小字，下面头像一行横向滚动，滚轮上下滚转横向，还能往哪边滚哪边渐隐
 * - 列表按消息页顺序（置顶 → 待办 → 草稿 → 最后消息时间）取前 12 个（排除当前会话），有未读 / @ 时右上角显示红点
 * - 聊天浮窗点击原地切换；独立窗口点击原地切换（目标会话已开窗则聚焦置顶）；⌘ / Ctrl + 点击均在独立窗口 / 新标签页打开
 */
import {computed, onMounted, ref, useTemplateRef} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {closeMenu} from '@/ui/menu'
import UserAvatar from '@/user/UserAvatar.vue'
import DialogAvatar from '../DialogAvatar.vue'
import {useDraftStore} from '../drafts'
import {openDialog, switchDialogWindow} from '../open'
import {compareDialogs, dialogNum, dialogVisible} from '../rules'
import {useDialogStore} from '../store'
import type {Dialog} from '../types'

const {currentId, single = false} = defineProps<{
    /** 当前会话 ID，不列出 */
    currentId: number
    /** 在会话独立窗口里：左键原地切换（已开窗则聚焦置顶），⌘ / Ctrl + 点击另开独立窗口 */
    single?: boolean
}>()

const MAX_ITEMS = 12
const FADE = 28

const dialogs = useDialogStore()
const drafts = useDraftStore()
const scroller = useTemplateRef<HTMLElement>('scroller')
const fadeLeft = ref(false)
const fadeRight = ref(false)

const items = computed(() => dialogs.visible
    .filter(dialog => dialog.id !== currentId && dialogVisible(dialog, 0))
    .sort((a, b) => compareDialogs(a, b, id => drafts.hasDraftTag(id)))
    .slice(0, MAX_ITEMS))

const maskStyle = computed(() => {
    if (!fadeLeft.value && !fadeRight.value) {
        return undefined
    }
    const mask = `linear-gradient(to right, transparent 0, currentColor ${fadeLeft.value ? FADE : 0}px, currentColor calc(100% - ${fadeRight.value ? FADE : 0}px), transparent 100%)`
    return {maskImage: mask, WebkitMaskImage: mask}
})

function updateFade() {
    const el = scroller.value
    if (!el) {
        return
    }
    const max = el.scrollWidth - el.clientWidth
    fadeLeft.value = el.scrollLeft > 1
    fadeRight.value = el.scrollLeft < max - 1
}

onMounted(updateFade)
useResizeObserver(scroller, updateFade)

/** 鼠标滚轮上下滚转成横向（触控板左右划照常） */
function onWheel(event: WheelEvent) {
    const el = scroller.value
    if (!el || el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        return
    }
    event.preventDefault()
    el.scrollLeft += event.deltaY
}

function select(dialog: Dialog, event: MouseEvent) {
    closeMenu()
    const newWindow = event.metaKey || event.ctrlKey
    if (single && !newWindow) {
        switchDialogWindow(dialog.id).catch(alertApiError)
    } else {
        openDialog(dialog.id, 0, newWindow).catch(alertApiError)
    }
}
</script>

<template>
    <div v-if="items.length > 0" :class="items.length > 3 && 'min-w-[166px]'">
        <div class="px-2.5 pt-1.5 text-[12px] leading-4 text-text-3">{{ $L('最近会话') }}</div>
        <div
            ref="scroller"
            class="flex w-0 min-w-full gap-2.5 overflow-x-auto overflow-y-hidden px-2.5 pt-2.5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            :style="maskStyle"
            @scroll="updateFade"
            @wheel="onWheel"
        >
            <button
                v-for="item in items"
                :key="item.id"
                v-tooltip="item.name"
                type="button"
                class="group/dialog relative flex shrink-0 cursor-pointer items-center justify-center"
                :aria-label="item.name"
                @click="select(item, $event)"
            >
                <span class="flex transition-transform duration-150 group-hover/dialog:scale-110">
                    <DialogAvatar v-if="item.type === 'group'" :avatar="item.avatar" :group-type="item.group_type" :size="28" />
                    <UserAvatar v-else-if="item.dialog_user" :userid="item.dialog_user.userid" :size="28" :dot="false" />
                    <DialogAvatar v-else person :size="28" />
                </span>
                <span
                    v-if="dialogNum(item) > 0"
                    class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-danger ring-2 ring-surface-overlay"
                />
            </button>
        </div>
        <div class="mx-1.5 my-1 h-px bg-separator" />
    </div>
</template>
