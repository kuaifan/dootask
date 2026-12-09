<script setup lang="ts">
/**
 * 消息页的会话列表：分类导航 + 通知权限提示 + 会话行
 * - 横屏：导航固定，列表在自己的滚动区里；竖屏：随页面滚动，导航吸顶在小标题条下方
 * - 点行打开会话（搜索结果定位到命中的消息，联系人结果按用户打开），搜索中选中的结果高亮
 * - 右键 / 长按：置顶、标记已读 / 未读、免打扰、独立窗口显示（Electron）、不显示、背景色（搜索时不弹）
 * - 再次点当前分类（或底栏再次点消息）：滚到下一个要处理的会话并抖动（未读 → 待办 → 标记未读）
 * - 当前会话变化时滚到可见位置；当前分类里没有它就切回「全部」
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Bell, BellOff, ChevronRight, EyeOff, MessageSquare, MessageSquareDot, Pin, PinOff} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {isElectron} from '@/platform/env'
import {appNotifyGranted, openAppNotifySetting} from '@/platform/notification'
import {DEFAULT_SWATCH, TASK_COLORS} from '@/task/colors'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {useCloseMenuOnScroll, type DropdownOption} from '@/ui/dropdown'
import {createLongPress} from '@/ui/long-press'
import DialogItem from './DialogItem.vue'
import {DooNewWindow} from './icons'
import DialogNav from './DialogNav.vue'
import type {DialogCategory} from './list'
import {closeDialog, currentDialog, openDialog, openDialogUser, openDialogWindow} from './open'
import {dialogNum, dialogUnread, silenceDisabled} from './rules'
import {useDialogRows, type DialogRow} from './rows'
import {useDialogStore} from './store'

const {keyword} = defineProps<{keyword: string}>()

const emit = defineEmits<{
    /** 正在搜索（搜索框显示转圈） */
    searching: [value: boolean]
}>()

const SHAKE_TIME = 800

const dialogs = useDialogStore()
const category = ref<DialogCategory>('')
const {rows, searching} = useDialogRows(category, () => keyword)
const list = useTemplateRef<HTMLElement>('list')
const menu = useTemplateRef<InstanceType<typeof DooDropdown>>('menu')

/** 搜索中点选的结果（同一会话可能有多条命中消息） */
const selectedKey = ref('')
const shakeKey = ref('')
const operateId = ref(0)
const operateOpen = ref(false)
let shakeTimer: ReturnType<typeof setTimeout> | undefined

const operateItem = computed(() => dialogs.find(operateId.value))

watch(searching, value => emit('searching', value), {immediate: true})
watch([() => keyword, category], () => {
    selectedKey.value = ''
})

function isActive(row: DialogRow): boolean {
    if (row.dialog.id !== currentDialog.id || !currentDialog.id) {
        return false
    }
    return keyword || row.remote ? row.key === selectedKey.value : true
}

function open(row: DialogRow) {
    if (operateOpen.value) {
        return
    }
    selectedKey.value = keyword || row.remote ? row.key : ''
    const task = row.userid ? openDialogUser(row.userid) : openDialog(row.dialog.id, row.searchMsgId ?? 0)
    task.catch(alertApiError)
}

const operateMenu = computed<DropdownOption[]>(() => {
    const item = operateItem.value
    if (!item) {
        return []
    }
    const unread = dialogUnread(item, true) > 0
    return [
        {label: item.top_at ? $L('取消置顶') : $L('置顶'), icon: item.top_at ? PinOff : Pin, command: 'top'},
        {label: unread ? $L('标记已读') : $L('标记未读'), icon: unread ? MessageSquare : MessageSquareDot, command: 'read'},
        {label: item.silence ? $L('允许消息通知') : $L('消息免打扰'), icon: item.silence ? Bell : BellOff, command: 'silence', disabled: silenceDisabled(item)},
        ...isElectron ? [{label: $L('独立窗口显示'), icon: DooNewWindow, command: 'window', divided: true}] : [],
        {label: $L('不显示该会话'), icon: EyeOff, command: 'hide', disabled: !!item.top_at},
        ...TASK_COLORS.slice(0, 6).map((color, index) => ({
            label: $L(color.name),
            color: color.primary || DEFAULT_SWATCH,
            command: `color:${color.color}`,
            checked: color.color === (item.color || ''),
            divided: index === 0,
        })),
    ]
})

async function onOperate(command: DropdownOption['command']) {
    const item = operateItem.value
    if (!item) {
        return
    }
    const action = String(command)
    try {
        if (action === 'top') {
            await dialogs.top(item.id)
            scrollToActive()
        } else if (action === 'read') {
            await dialogs.mark(item.id, dialogUnread(item, true) > 0 ? 'read' : 'unread')
        } else if (action === 'silence') {
            await dialogs.silence(item.id, !item.silence)
        } else if (action === 'window') {
            openDialogWindow(item.id)
        } else if (action === 'hide') {
            await dialogs.hide(item.id)
            if (currentDialog.id === item.id) {
                closeDialog()
            }
        } else if (action.startsWith('color:')) {
            await dialogs.color(item.id, action.slice(6))
        }
    } catch (error) {
        alertApiError(error)
    }
}

function openMenu(id: number, x: number, element: Element) {
    if (keyword || !dialogs.find(id)) {
        return
    }
    operateId.value = id
    const {top, height} = element.getBoundingClientRect()
    menu.value?.openAt({x, y: top, height})
}

/** 按下的是不是手指：触屏长按也会发 contextmenu（安卓），交给长按计时处理 */
let pointerType = ''

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    press.down(event)
}

function onContextMenu(row: DialogRow, event: MouseEvent) {
    event.preventDefault()
    if (pointerType !== 'touch') {
        openMenu(row.dialog.id, event.clientX, event.currentTarget as Element)
    }
}

const press = createLongPress((point, target) => {
    openMenu(Number((target as HTMLElement).dataset['id']), point.x, target)
})

function rowElement(key: string): HTMLElement | null | undefined {
    return list.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
}

/** 滚到下一个要处理的会话并抖动：未读 → 待办 → 标记未读 */
function shakeUnread() {
    const list = rows.value
    const row = list.find(({dialog}) => dialogNum(dialog) > 0)
        ?? list.find(({dialog}) => (dialog.todo_num ?? 0) > 0)
        ?? list.find(({dialog}) => dialogUnread(dialog, true) > 0)
    if (!row || shakeKey.value === row.key) {
        return
    }
    rowElement(row.key)?.scrollIntoView({block: 'nearest', behavior: 'smooth'})
    shakeKey.value = row.key
    clearTimeout(shakeTimer)
    shakeTimer = setTimeout(() => {
        shakeKey.value = ''
    }, SHAKE_TIME)
}

/** 当前会话滚到可见位置；当前分类里没有它就切回全部 */
function scrollToActive() {
    void nextTick(() => {
        const active = list.value?.querySelector('[data-active]')
        if (active) {
            active.scrollIntoView({block: 'nearest'})
        } else if (category.value && !keyword && dialogs.find(currentDialog.id)) {
            category.value = ''
            void nextTick(() => list.value?.querySelector('[data-active]')?.scrollIntoView({block: 'nearest'}))
        }
    })
}

watch(() => currentDialog.id, id => {
    if (id > 0 && !windowState.portrait) {
        scrollToActive()
    }
}, {immediate: true})

// 清空搜索（如点了会话输入框）后回到当前会话
watch(() => keyword, (value, old) => {
    if (!value && old && !windowState.portrait) {
        scrollToActive()
    }
})

// 菜单按弹出时的位置摆放，列表一滚动就收起
useCloseMenuOnScroll(() => list.value, () => operateOpen.value, () => menu.value?.close())

defineExpose({shakeUnread, scrollToActive})
</script>

<template>
    <div class="flex min-h-0 flex-col">
        <DialogNav
            v-if="!keyword"
            v-model="category"
            :dialogs="dialogs.visible"
            :class="windowState.portrait
                ? 'sticky top-[calc(var(--safe-top)+43px)] z-11 bg-mobile-bar pt-[5px] pb-2.5 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-bottom after:scale-y-50 after:bg-fill-pressed'
                : 'shrink-0 px-2.5 pb-2.5'"
            @reselect="shakeUnread"
        />
        <div
            v-if="!appNotifyGranted"
            class="flex cursor-pointer items-center justify-between border-warning-border bg-warning-soft"
            :class="windowState.portrait ? 'border-b px-4 py-2' : 'mx-3 my-2 rounded-md border px-3 py-1.5'"
            @click="openAppNotifySetting"
        >
            {{ $L('未开启通知权限') }}<DooIcon :icon="ChevronRight" class="text-[16px]" />
        </div>
        <component
            :is="windowState.portrait ? 'div' : 'DooScrollbar'"
            :class="windowState.portrait ? 'flex-[1_0_auto] bg-mobile-page' : 'min-h-0 flex-1'"
        >
            <ul ref="list">
                <DialogItem
                    v-for="(row, index) in rows"
                    :key="row.key"
                    :data-key="row.key"
                    :data-id="row.dialog.id"
                    :data-active="isActive(row) ? '' : undefined"
                    :dialog="row.dialog"
                    :current="row.dialog.id === currentDialog.id"
                    :active="isActive(row)"
                    :operate="operateOpen && operateId === row.dialog.id && !row.searchMsgId"
                    :top="!keyword && !!row.dialog.top_at"
                    :line="windowState.portrait && index < rows.length - 1"
                    :class="{'animate-shake': shakeKey === row.key, 'scroll-mt-[calc(var(--safe-top)+88px)]': windowState.portrait}"
                    @click="open(row)"
                    @contextmenu="onContextMenu(row, $event)"
                    @pointerdown="onPointerDown"
                    @pointermove="press.cancel"
                    @pointerup="press.cancel"
                    @pointercancel="press.cancel"
                />
                <li v-if="rows.length === 0 && !searching" class="list-none p-6 text-center leading-[22px] text-text-3">
                    {{ keyword ? $L('没有任何与"(*)"相关的结果', keyword) : $L('没有任何会话') }}
                </li>
            </ul>
        </component>
        <DooDropdown
            ref="menu"
            v-model:open="operateOpen"
            trigger="manual"
            :placement="windowState.portrait ? 'top' : 'bottom'"
            :items="operateMenu"
            @command="onOperate"
        />
    </div>
</template>
