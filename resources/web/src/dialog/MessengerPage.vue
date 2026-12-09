<script setup lang="ts">
/**
 * 消息页（/manage/messenger/:dialogAction，dialog 消息 / contacts 通讯录）
 * - 横屏：左栏（搜索、会话列表、底部切换消息 / 通讯录）+ 右侧当前会话；竖屏：大标题 + 搜索 + 列表，页面整体滚动
 * - 搜索框 Esc 清空；输入调试口令（log.o / log.c）开关 vConsole
 * - 每次进入刷新会话列表（首次立即，之后 1s 后；窗口回到前台 1s 后）；App 里顺便检查通知权限
 * - 地址带 dialog_id 时打开该会话；两个 Tab 各自记住滚动位置
 * - 底栏 / 底部菜单再次点消息：滚到下一个要处理的会话并抖动
 * - 通讯录可切换按字母 / 按部门显示（竖屏在大标题右侧，横屏在搜索框右侧）
 */
import {computed, nextTick, onActivated, onDeactivated, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {createReusableTemplate} from '@vueuse/core'
import {MessageSquareText, MessagesSquare, Search, TextAlignJustify, TextAlignStart, User, Users} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import ContactsList from '@/contacts/ContactsList.vue'
import {contactsViewMode, toggleContactsViewMode} from '@/contacts/data'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {hideKeyboard, setKeyboardAvoid} from '@/platform/keyboard'
import {checkAppNotifyPermission} from '@/platform/notification'
import {vconsoleCommand} from '@/platform/vconsole'
import {windowActive} from '@/platform/window-active'
import {useBadgeStore} from '@/shell/badges'
import {registerCommand} from '@/shell/commands'
import LargeHeader from '@/shell/mobile/LargeHeader.vue'
import {tabLocation} from '@/shell/tabs'
import DialogList from './DialogList.vue'
import DialogWindow from './DialogWindow.vue'
import {messengerKeywords, type MessengerTab} from './messenger-search'
import {currentDialog, openDialog} from './open'
import {useDialogStore} from './store'

const REFRESH_DELAY = 1000

const [DefineSearch, ReuseSearch] = createReusableTemplate()

const route = useRoute()
const dialogs = useDialogStore()
const badges = useBadgeStore()

const root = useTemplateRef<HTMLElement>('root')
const searchBox = useTemplateRef<HTMLElement>('searchBox')
const list = useTemplateRef<InstanceType<typeof DialogList>>('list')
const header = useTemplateRef<InstanceType<typeof LargeHeader>>('header')

const tab = computed<MessengerTab>(() => route.params['dialogAction'] === 'contacts' ? 'contacts' : 'dialog')
usePageTitle(() => tab.value === 'contacts' ? $L('通讯录') : $L('消息'))
const searching = ref(false)
const contactsLoading = ref(false)
const pageActive = ref(false)
const scrollTops: Record<MessengerTab, number> = {dialog: 0, contacts: 0}

const keyword = computed({
    get: () => messengerKeywords[tab.value],
    set: value => {
        messengerKeywords[tab.value] = value
    },
})

const searchLoading = computed(() => tab.value === 'dialog' ? searching.value : contactsLoading.value)
const viewModeLabel = computed(() => contactsViewMode.value === 'department' ? $L('按字母显示') : $L('按部门显示'))

const placeholder = computed(() => tab.value === 'dialog' && dialogs.loading > 0 ? $L('更新中...') : $L('搜索'))

watch(keyword, value => {
    if (vconsoleCommand(value)) {
        keyword.value = ''
    }
})

function switchTab(target: MessengerTab) {
    if (target === tab.value) {
        if (target === 'dialog') {
            list.value?.shakeUnread()
        }
        return
    }
    goForward(tabLocation(target), true)
}

// 竖屏页面整体滚动：切换 Tab 时各自恢复
watch(tab, (value, old) => {
    const el = root.value
    if (!el || !windowState.portrait) {
        return
    }
    scrollTops[old] = el.scrollTop
    void nextTick(() => {
        el.scrollTop = scrollTops[value]
        header.value?.syncCompact()
    })
})

/** 刷新会话列表：只在消息 Tab；离开或重复触发时取消上一次 */
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let refreshed = false

function refresh(delay: number) {
    clearTimeout(refreshTimer)
    if (tab.value !== 'dialog') {
        return
    }
    refreshTimer = setTimeout(() => {
        dialogs.load().catch(error => console.warn('[dialog]', error))
    }, delay)
}

watch(windowActive, active => {
    if (active && !refreshTimer) {
        refresh(REFRESH_DELAY)
    }
})

let offReselect: (() => void) | undefined

onActivated(() => {
    pageActive.value = true
    refresh(refreshed ? REFRESH_DELAY : 0)
    refreshed = true
    void checkAppNotifyPermission()
    if (!windowState.portrait && currentDialog.id > 0) {
        list.value?.scrollToActive()
    }
    offReselect = registerCommand('tab.reselect', name => {
        if (name === 'dialog') {
            list.value?.shakeUnread()
        }
    })
})

onDeactivated(() => {
    pageActive.value = false
    clearTimeout(refreshTimer)
    refreshTimer = undefined
    offReselect?.()
})

onMounted(() => {
    const id = Number(route.query['dialog_id']) || 0
    if (id > 0) {
        openDialog(id).catch(alertApiError)
    }
})

function onSearchFocus() {
    setKeyboardAvoid(false)
}

function onSearchBlur() {
    setKeyboardAvoid(true)
}

function onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        keyword.value = ''
    }
}
</script>

<template>
    <div
        ref="root"
        :class="windowState.portrait
            ? 'flex flex-col bg-[linear-gradient(var(--color-mobile-bar)_50%,var(--color-mobile-page)_50%)] [--mobile-header-bg:var(--color-mobile-bar)]'
            : 'flex overflow-hidden! bg-canvas pt-0! pb-0!'"
    >
        <DefineSearch>
            <form
                :class="windowState.portrait ? 'px-4 pt-3 pb-1.5' : 'titlebar-area flex h-[54px] shrink-0 items-center px-3'"
                action="javascript:void(0)"
                @submit.prevent="hideKeyboard"
            >
                <div
                    ref="searchBox"
                    class="titlebar-no-drag flex flex-1 items-center overflow-hidden px-1.5"
                    :class="windowState.portrait ? 'h-9 rounded-[10px] bg-surface' : 'mx-1 rounded-[12px] bg-fill'"
                >
                    <div class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[16px] text-text-3">
                        <DooSpin v-if="searchLoading" class="*:text-[14px]" />
                        <DooIcon v-else :icon="Search" />
                    </div>
                    <DooInput
                        v-model="keyword"
                        class="flex-1 px-2"
                        type="search"
                        plain
                        clearable
                        :placeholder="placeholder"
                        @focus="onSearchFocus"
                        @blur="onSearchBlur"
                        @keydown="onSearchKeydown"
                    />
                </div>
                <button
                    v-if="tab === 'contacts' && !windowState.portrait"
                    v-tooltip="viewModeLabel"
                    type="button"
                    class="flex h-8 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-3"
                    :aria-label="viewModeLabel"
                    @click="toggleContactsViewMode"
                >
                    <DooIcon v-if="contactsViewMode === 'department'" :icon="TextAlignStart" class="text-[16px]" />
                    <DooIcon v-else :icon="Users" class="text-[20px]" />
                </button>
            </form>
        </DefineSearch>
        <template v-if="windowState.portrait">
            <LargeHeader ref="header" class="bg-mobile-bar" :title="tab === 'contacts' ? $L('通讯录') : $L('消息')" :compact-target="() => searchBox" :compact-divider="false">
                <template v-if="tab === 'contacts'" #right>
                    <button
                        type="button"
                        class="flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-surface text-[18px] text-text-2"
                        :aria-label="viewModeLabel"
                        @click="toggleContactsViewMode"
                    >
                        <DooIcon :icon="contactsViewMode === 'department' ? TextAlignJustify : Users" />
                    </button>
                </template>
                <ReuseSearch />
            </LargeHeader>
            <DialogList v-show="tab === 'dialog'" ref="list" class="flex-[1_0_auto]" :keyword="messengerKeywords.dialog" @searching="searching = $event" />
            <ContactsList
                v-show="tab === 'contacts'"
                class="flex-[1_0_auto]"
                :keyword="messengerKeywords.contacts"
                :active="pageActive && tab === 'contacts'"
                @loading="contactsLoading = $event"
            />
        </template>
        <template v-else>
            <!-- 横屏不用页面区统一让出的状态栏、底部横条，改由两栏各自让出，中间的分隔线贯穿到屏幕上下边缘 -->
            <div class="relative flex h-full w-[30%] max-w-80 min-w-60 shrink-0 flex-col pt-(--safe-top) pb-(--safe-bottom)">
                <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
                <div class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
                <ReuseSearch />
                <DialogList v-show="tab === 'dialog'" ref="list" class="min-h-0 flex-1" :keyword="messengerKeywords.dialog" @searching="searching = $event" />
                <ContactsList
                    v-show="tab === 'contacts'"
                    class="flex-1"
                    :keyword="messengerKeywords.contacts"
                    :active="pageActive && tab === 'contacts'"
                    @loading="contactsLoading = $event"
                />
                <div class="flex h-[52px] shrink-0 items-center justify-center border-t border-separator">
                    <button
                        type="button"
                        class="mx-6 flex cursor-pointer text-[24px] opacity-90"
                        :class="tab === 'dialog' ? 'text-primary' : 'text-text-4'"
                        :aria-label="$L('消息')"
                        @click="switchTab('dialog')"
                    >
                        <DooBadge size="small" :count="badges.messages.total">
                            <DooIcon :icon="MessagesSquare" />
                        </DooBadge>
                    </button>
                    <button
                        type="button"
                        class="mx-6 flex cursor-pointer text-[24px] opacity-90"
                        :class="tab === 'contacts' ? 'text-primary' : 'text-text-4'"
                        :aria-label="$L('通讯录')"
                        @click="switchTab('contacts')"
                    >
                        <DooIcon :icon="User" />
                    </button>
                </div>
            </div>
            <div class="w-px shrink-0 bg-separator" />
            <div class="relative min-w-0 flex-1 pt-(--safe-top) pb-(--safe-bottom)">
                <DialogWindow v-if="currentDialog.id > 0" :dialog-id="currentDialog.id" :locate-msg="{id: currentDialog.msgId, seq: currentDialog.seq}" class="h-full" />
                <div v-else class="flex h-full flex-col items-center justify-center">
                    <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
                    <div class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
                    <div class="flex size-[86px] items-center justify-center rounded-full bg-fill text-[46px] text-text-4">
                        <DooIcon :icon="MessageSquareText" />
                    </div>
                    <span class="mt-4 rounded-[14px] bg-fill px-[15px] py-1 text-text-4">{{ $L('选择一个会话开始聊天') }}</span>
                </div>
            </div>
        </template>
    </div>
</template>
