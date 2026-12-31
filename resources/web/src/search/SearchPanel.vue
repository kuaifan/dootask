<script setup lang="ts">
/**
 * 全局搜索面板（输入框、类型栏、结果列表）：桌面端由 SearchModal 放在弹窗里，手机端由 SearchPage 承载（page）
 * - 类型栏只列出有结果的类型（支持内置源与动态插件内容源），放不下时横向滑动，两端渐隐
 * - 「全部」下每类按 groupLimit / provider.allLimit 截断，超出或可能还有更多时分类标题右侧「查看全部」
 * - 桌面端支持方向键 ↑ / ↓ 选择结果、Enter 直接打开（应用项支持 ⌘ / Ctrl + Enter 独立窗口打开）
 * - 触屏设备有结果时打开不聚焦（免得键盘挡住结果），force 时总是聚焦；拖动结果时收起 App 键盘
 * - AI 可用时结果上方是 AI 搜索（SearchAnswer）：搜索框按 Tab 搜当前输入；回答显示时不显示空状态；App 隐藏 AI 时去掉 AI 机器人单聊结果
 * - 关键词交给 AI 助手页面上下文（searchViewing，弹窗、搜索页各一份）
 *
 * 事件：close 点关闭；leave 打开的结果会离开当前界面（跳页面，或在消息页内打开会话），任务、会话浮窗叠在上面打开不触发；AI 回答里的链接同样规则
 */
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {useEventListener, useResizeObserver} from '@vueuse/core'
import {useRoute} from 'vue-router'
import {ChevronDown, ChevronUp, CircleX, Search, X} from 'lucide-vue-next'
import SearchAnswer from '@/ai/SearchAnswer.vue'
import type {DootaskLinkType} from '@/app/dootask-link'
import {goForward} from '@/app/navigation'
import {openGlobalSystemCard} from '@/application/open'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import FileIcon from '@/file/FileIcon.vue'
import {shakeFile} from '@/file/shake'
import {$L} from '@/i18n'
import {currentMicroAppId} from '@/microapp/host'
import {useMicroAppStore} from '@/microapp/store'
import {recentAppNames} from '@/microapp/switcher'
import {hideKeyboard, setKeyboardAvoid} from '@/platform/keyboard'
import {runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import DooInput from '@/ui/DooInput.vue'
import EmptyIcon from '@/ui/EmptyIcon.vue'
import {dialog} from '@/ui/dialog'
import {useTouch} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import {pluginProvidersLoaded, recentSearchAppIds, recordRecentSearchApp, restorePluginSearchProviders} from './plugins'
import {formatActivity, type SearchItem, type SearchTag, type SearchType} from './sources'
import {ON_DEMAND_TOP_LIMIT, useSearch} from './use-search'
import {searchViewing} from './viewing'

const {page = false, contextApp = ''} = defineProps<{
    page?: boolean
    /** 手机搜索页由路由带入的来源应用 ID（桌面弹窗直接实时取 frontmostApp） */
    contextApp?: string
}>()

const emit = defineEmits<{
    close: []
    leave: []
}>()

const route = useRoute()
const touch = useTouch()
const input = useTemplateRef<InstanceType<typeof DooInput>>('input')
const tagsEl = useTemplateRef<HTMLElement>('tags')
const listEl = useTemplateRef<HTMLElement>('list')
const aiAnswer = useTemplateRef<InstanceType<typeof SearchAnswer>>('aiAnswer')
const microApps = useMicroAppStore()
const system = useSystemStore()

function currentAppId(): string {
    return page ? contextApp.trim() : currentMicroAppId(route)
}

const ACTION_PILL_BASE = 'inline-flex cursor-pointer items-center rounded-full bg-fill text-text-2 transition-colors duration-150 hover:bg-primary-soft hover:text-primary-text disabled:cursor-wait disabled:opacity-70'
const ACTION_PILL_SIZE = computed(() => page
    ? 'h-9 px-3.5 text-[13.5px]'
    : 'h-7.5 px-2.75 text-[12.5px] pointer-coarse:h-9 pointer-coarse:px-3.5 pointer-coarse:text-[13.5px]')

restorePluginSearchProviders()

function resolveAppMeta(appId: string): {name: string, icon: string} | null {
    const menu = microApps.menus.find(item => item.id === appId && item.location === 'application')
        ?? microApps.menus.find(item => item.id === appId)
    return menu ? {name: menu.label, icon: menu.icon} : null
}

const {
    keyword,
    action,
    searching,
    items,
    groups,
    tagTypes,
    tagTabs,
    searchableAppIds,
    contextAppMeta,
    drillAppId,
    drillAppMeta,
    onDemandPills,
    totalOnDemandCount,
    batchProgress,
    syncContextApp,
    drillIntoApp,
    exitDrillApp,
    searchOnDemand,
    searchAllOnDemand,
    reset: resetSearch,
} = useSearch(
    computed(() => page ? 3 : 10),
    computed(() => system.appAiHidden),
    undefined,
    {
        getCurrentAppId: currentAppId,
        getRecentAppNames: recentAppNames,
        getRecentSearchAppIds: recentSearchAppIds,
        recordRecentSearchApp,
        providersLoaded: pluginProvidersLoaded,
        resolveAppMeta,
    },
)

const moreAppsOpen = ref(false)
watch(keyword, () => {
    moreAppsOpen.value = false
})
watch(() => contextApp, id => {
    if (page) {
        syncContextApp(id)
    }
}, {immediate: true})

const viewingKey = page ? 'pageKeyword' : 'modalKeyword'
watch(() => keyword.value.trim(), value => (searchViewing[viewingKey] = value), {immediate: true})
onBeforeUnmount(() => (searchViewing[viewingKey] = ''))

const aiAvailable = computed(() => microApps.assistantVisible && !drillAppId.value)
const aiShowing = ref(false)

/** 没有结果时的空状态：AI 回答显示时不显示；AI 可用时没输入由 AI 搜索的说明顶替 */
const showEmpty = computed(() => {
    if (items.value.length > 0 || aiShowing.value) {
        return false
    }
    return !aiAvailable.value || searching.value || !!keyword.value.trim()
})

const hasMoreOnDemand = computed(() => onDemandPills.value.length > ON_DEMAND_TOP_LIMIT)
const visibleOnDemandPills = computed(() => (hasMoreOnDemand.value && !moreAppsOpen.value)
    ? onDemandPills.value.slice(0, ON_DEMAND_TOP_LIMIT)
    : onDemandPills.value)
const uncheckedOnDemandCount = computed(() => onDemandPills.value.filter(pill => pill.status === 'idle' || pill.status === 'failed').length)
const allOnDemandChecked = computed(() => onDemandPills.value.length > 0 && onDemandPills.value.every(pill => pill.status === 'loaded'))
const anyOnDemandLoading = computed(() => batchProgress.value.active || onDemandPills.value.some(pill => pill.status === 'loading'))
const showSearchAllOnDemand = computed(() => {
    if (uncheckedOnDemandCount.value === 0) {
        return false
    }
    return (hasMoreOnDemand.value && moreAppsOpen.value) || (!hasMoreOnDemand.value && onDemandPills.value.length >= 2)
})
const showOnDemandSection = computed(() => {
    if (!keyword.value.trim() || drillAppId.value || action.value || onDemandPills.value.length === 0) {
        return false
    }
    return !searching.value || items.value.length > 0 || anyOnDemandLoading.value
})

const placeholder = computed(() => {
    if (drillAppMeta.value) {
        return $L('在「(*)」中搜索', drillAppMeta.value.name)
    }
    if (contextAppMeta.value) {
        if (!aiAvailable.value) {
            return $L('搜索关键字（已含当前「(*)」）', contextAppMeta.value.name)
        }
        return page
            ? $L('搜索，含当前「(*)」', contextAppMeta.value.name)
            : $L('搜索关键字（已含当前「(*)」），或问 AI', contextAppMeta.value.name)
    }
    if (!aiAvailable.value) {
        return $L('请输入关键字')
    }
    return page ? $L('搜索，或让 AI 帮你找') : $L('搜索关键字，或用一句话描述让 AI 帮你找')
})

const shortKey = computed(() => {
    const chars = Array.from(keyword.value.trim())
    return chars.length > 12 ? `${chars.slice(0, 12).join('')}…` : chars.join('')
})

const TAG_TONES: Record<SearchTag['tone'], string> = {
    success: 'bg-success',
    danger: 'bg-danger',
    warning: 'bg-warning',
    muted: 'bg-text-4',
    info: 'bg-info',
}

/* ---------- 键盘上下选择与回车打开 ---------- */

const flatItems = computed(() => groups.value.flatMap(group => group.items))
const activeKey = ref('')

function itemKey(item: SearchItem): string {
    return `${item.type}:${item.uid}`
}

watch([flatItems, touch], ([list, isTouch]) => {
    if (isTouch || list.length === 0) {
        activeKey.value = ''
        return
    }
    if (!list.some(item => itemKey(item) === activeKey.value)) {
        activeKey.value = itemKey(list[0]!)
    }
}, {immediate: true})

function moveActive(delta: 1 | -1) {
    const list = flatItems.value
    if (list.length === 0) {
        return
    }
    const current = list.findIndex(item => itemKey(item) === activeKey.value)
    const next = current < 0 ? (delta > 0 ? 0 : list.length - 1) : (current + delta + list.length) % list.length
    activeKey.value = itemKey(list[next]!)
    void nextTick(() => {
        listEl.value?.querySelector<HTMLElement>('[data-search-active]')?.scrollIntoView({block: 'nearest'})
    })
}

// 类型栏两端渐隐：还能往哪边滑就在哪边渐隐
const fade = ref({left: false, right: false})
function updateFade() {
    const el = tagsEl.value
    if (!el) {
        fade.value = {left: false, right: false}
        return
    }
    const max = el.scrollWidth - el.clientWidth
    fade.value = {left: max > 1 && el.scrollLeft > 1, right: max > 1 && el.scrollLeft < max - 1}
}
watch(tagTypes, () => nextTick(updateFade))
useResizeObserver(tagsEl, updateFade)

const fadeMask = computed(() => {
    const {left, right} = fade.value
    if (left && right) {
        return 'linear-gradient(90deg, transparent, black 32px, black calc(100% - 32px), transparent)'
    }
    if (left) {
        return 'linear-gradient(90deg, transparent, black 32px)'
    }
    return right ? 'linear-gradient(90deg, black calc(100% - 32px), transparent)' : undefined
})

function selectTag(type: SearchType | '', target?: HTMLElement) {
    action.value = type
    void nextTick(() => {
        const el = target ?? tagsEl.value?.querySelector<HTMLElement>('[data-active]')
        el?.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'smooth'})
        setScrollTop(0)
    })
}

function clearKeyword() {
    keyword.value = ''
    input.value?.focus()
}

function canDrillItem(item: SearchItem): item is Extract<SearchItem, {type: 'app'}> {
    return item.type === 'app' && item.raw.kind === 'micro' && !!item.raw.micro?.id && searchableAppIds.value.has(item.raw.micro.id)
}

function onDrillIntoApp(appId: string) {
    moreAppsOpen.value = false
    drillIntoApp(appId)
    setScrollTop(0)
    void nextTick(() => input.value?.focus({cursor: 'end', preventScroll: true}))
}

function onExitDrill() {
    moreAppsOpen.value = false
    exitDrillApp()
    setScrollTop(0)
    void nextTick(() => input.value?.focus({cursor: 'end', preventScroll: true}))
}

function leaveIfInMessenger() {
    if (route.name === 'manage-messenger') {
        emit('leave')
    }
}

function open(item: SearchItem, newWindow = false) {
    switch (item.type) {
        case 'app':
            emit('leave')
            if (item.raw.kind === 'micro' && item.raw.micro) {
                runCommand('microapp.open', {...item.raw.micro, newWindow})
            } else if (item.raw.kind === 'system' && item.raw.system) {
                openGlobalSystemCard(item.raw.system)
            }
            break
        case 'task':
            runCommand('task.open', item.id)
            break
        case 'project':
            if (item.raw.archived_at) {
                void dialog.warning($L('项目已归档，无法查看'))
                return
            }
            emit('leave')
            goForward({name: 'manage-project', params: {projectId: item.id}})
            break
        case 'message': {
            const msgId = Number(item.raw.search_msg_id)
            if (/^\d+$/.test(String(item.raw.search_msg_id ?? '')) && msgId > 0) {
                runCommand('dialog.locate', {dialogId: item.id, msgId})
            } else {
                runCommand('dialog.open', item.id)
            }
            leaveIfInMessenger()
            break
        }
        case 'contact':
            runCommand('dialog.openUser', item.id)
            leaveIfInMessenger()
            break
        case 'file':
            emit('leave')
            goForward({name: 'manage-file', params: {folderId: item.raw.pid}})
            shakeFile(item.id)
            break
        default:
            // 未来插件内容搜索源（plugin:<appid>）复用同一微应用打开命令与 query 直达详情
            emit('leave')
            runCommand('microapp.open', {id: item.raw.appId, key: item.raw.key, query: item.raw.query, newWindow})
            break
    }
}

/** Tab：AI 搜索当前输入；Backspace（空输入时）退出单应用搜索；方向键 ↑ / ↓ 切换结果，Enter 直接打开 */
function onKeydown(event: KeyboardEvent) {
    if (event.isComposing) {
        return
    }
    if (event.key === 'Backspace' && !keyword.value && drillAppId.value) {
        event.preventDefault()
        onExitDrill()
        return
    }
    if (event.key === 'Tab' && !event.shiftKey && aiAvailable.value && keyword.value.trim()) {
        event.preventDefault()
        aiAnswer.value?.trigger()
        setScrollTop(0)
        return
    }
    if (event.key === 'ArrowDown') {
        if (flatItems.value.length > 0) {
            event.preventDefault()
            moveActive(1)
        }
        return
    }
    if (event.key === 'ArrowUp') {
        if (flatItems.value.length > 0) {
            event.preventDefault()
            moveActive(-1)
        }
        return
    }
    if (event.key === 'Enter' && !page && flatItems.value.length > 0) {
        const target = flatItems.value.find(item => itemKey(item) === activeKey.value) ?? flatItems.value[0]
        if (target) {
            event.preventDefault()
            open(target, event.metaKey || event.ctrlKey)
        }
    }
}

/** AI 回答里点了链接 / 继续追问：任务浮窗叠在上面不收起；会话打开后在消息页才收起 */
function onAiNavigate(type: DootaskLinkType | 'assistant') {
    if (type === 'task') {
        return
    }
    if (type === 'message' || type === 'contact') {
        void nextTick(leaveIfInMessenger)
        return
    }
    emit('leave')
}

// 手机页的搜索框在顶部，聚焦时关掉键盘避让，免得整页被顶上去
function onFocusin() {
    if (page) {
        setKeyboardAvoid(false)
    }
}

function onFocusout() {
    if (page) {
        setKeyboardAvoid(true)
    }
}

useEventListener(listEl, 'touchstart', hideKeyboard, {passive: true})

function setScrollTop(top: number) {
    if (listEl.value) {
        listEl.value.scrollTop = top
    }
}

defineExpose({
    /** 聚焦输入框，光标放到最后；触屏设备有结果时不聚焦，force 时总是聚焦 */
    focus(force = false) {
        if (!force && touch.value && items.value.length > 0) {
            return
        }
        void nextTick(() => input.value?.focus({cursor: 'end', preventScroll: true}))
    },
    getScrollTop: () => listEl.value?.scrollTop ?? 0,
    setScrollTop,
    /** 同步当前所在微应用（弹窗保活打开时调用：无保留内容时才绑定） */
    syncContextApp(appId: string, force = false) {
        syncContextApp(appId, force)
    },
    /** 填入关键词开始搜索 */
    setKeyword(value: string) {
        keyword.value = value
        setScrollTop(0)
    },
    /** 清空关键词与结果 */
    reset() {
        moreAppsOpen.value = false
        resetSearch()
        setScrollTop(0)
    },
})
</script>

<template>
    <div class="flex min-h-0 flex-auto flex-col" :class="page && 'h-full bg-surface'">
        <div class="shrink-0" :class="page && 'rounded-b-[14px] bg-bg px-3 pt-[calc(var(--safe-top)+8px)] pb-3'">
            <div class="flex items-center" :class="page ? 'gap-2.5' : 'p-1.5'">
                <div
                    class="group/input flex h-10 min-w-0 flex-1 items-center"
                    :class="page ? 'rounded-[20px] bg-surface pr-2 pl-1' : 'rounded-md px-1.5 py-2'"
                >
                    <span class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[18px] text-text-3">
                        <i v-if="searching" class="size-3.5 animate-spin-fast rounded-full border-2 border-current border-r-transparent" />
                        <DooIcon v-else :icon="Search" />
                    </span>
                    <div
                        v-if="drillAppMeta"
                        class="mr-0.5 ml-2 inline-flex h-6 max-w-38 shrink-0 items-center gap-1.5 rounded-md bg-fill pr-1 pl-1.5 text-[12.5px] font-medium text-text"
                    >
                        <span
                            v-if="drillAppMeta.icon"
                            class="size-3.5 shrink-0 rounded-[3px] bg-contain bg-center bg-no-repeat"
                            :style="{backgroundImage: `url(${drillAppMeta.icon})`}"
                        />
                        <span class="truncate">{{ drillAppMeta.name }}</span>
                        <button
                            type="button"
                            class="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-text-3 hover:bg-fill-hover hover:text-text"
                            :title="$L('返回全部搜索')"
                            :aria-label="$L('返回全部搜索')"
                            @click="onExitDrill"
                        >
                            <DooIcon :icon="X" class="text-[12px]" />
                        </button>
                    </div>
                    <form class="min-w-0 flex-1" action="javascript:void(0)" @submit.prevent="hideKeyboard" @focusin="onFocusin" @focusout="onFocusout">
                        <DooInput
                            ref="input"
                            v-model="keyword"
                            type="search"
                            plain
                            class="text-[15px]"
                            :class="page ? 'px-1' : 'px-2'"
                            :placeholder="placeholder"
                            @keydown="onKeydown"
                        />
                    </form>
                    <i
                        v-if="keyword"
                        class="flex size-7 shrink-0 cursor-pointer items-center justify-center text-[18px] text-text-4 transition-[color,opacity,visibility] duration-200 hover:text-text-3 [@media(hover:hover)]:invisible [@media(hover:hover)]:opacity-0 group-hover/input:visible group-hover/input:opacity-100"
                        :class="!page && '-mr-1'"
                        @mousedown.prevent
                        @click="clearKeyword"
                    >
                        <DooIcon :icon="CircleX" solid />
                    </i>
                </div>
                <button
                    type="button"
                    class="group/close flex shrink-0 cursor-pointer items-center justify-center"
                    :class="page ? 'size-10 rounded-full bg-surface text-text' : 'h-10 px-4 text-text-3 hover:text-text'"
                    :aria-label="$L('关闭')"
                    @click="emit('close')"
                >
                    <DooIcon :icon="X" class="text-[22px]" :class="!page && 'transition-transform duration-300 group-hover/close:-rotate-90'" />
                </button>
            </div>
            <div
                v-if="tagTypes.length > 0 && !drillAppId"
                ref="tags"
                class="flex overflow-x-auto overflow-y-hidden scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                :class="page ? '-mx-3 gap-2 px-3 pt-3' : 'gap-2.5 border-t border-separator px-5 pt-3.5'"
                :style="fadeMask && {maskImage: fadeMask}"
                @scroll="updateFade"
            >
                <button
                    v-for="tag in tagTabs"
                    :key="tag.type"
                    type="button"
                    class="shrink-0 cursor-pointer whitespace-nowrap transition-colors duration-200"
                    :class="[
                        page ? 'flex h-8.5 items-center rounded-[17px] px-4 leading-none' : 'rounded-2xl border px-3.5 leading-7.5',
                        tag.type === action
                            ? 'border-primary bg-primary text-on-accent'
                            : page ? 'bg-surface text-text' : 'border-border text-text',
                    ]"
                    :data-active="tag.type === action || undefined"
                    @click="selectTag(tag.type, $event.currentTarget as HTMLElement)"
                >
                    {{ tag.translated ? tag.name : $L(tag.name) }}
                </button>
            </div>
        </div>

        <div class="flex min-h-0 flex-auto flex-col" :class="!page && (tagTypes.length === 0 || !!drillAppId) && 'border-t border-separator'">
            <div
                ref="list"
                class="overflow-auto overscroll-contain"
                :class="page
                    ? 'flex-auto pb-(--safe-bottom)'
                    : 'max-h-[calc(100dvh-305px)] [@media(height<=900px)]:max-h-[calc(100dvh-175px)]'"
            >
                <SearchAnswer
                    v-if="aiAvailable"
                    ref="aiAnswer"
                    :keyword="keyword"
                    :mobile="page"
                    @fill="keyword = $event"
                    @showing="aiShowing = $event"
                    @navigate="onAiNavigate"
                />
                <div
                    v-if="showEmpty"
                    class="flex flex-col items-center justify-center text-center leading-[1.6]"
                    :class="aiAvailable || showOnDemandSection ? 'px-6 pt-8 pb-6' : 'h-67 px-6 pt-3.5 pb-12'"
                >
                    <span
                        v-if="drillAppMeta && !keyword.trim() && drillAppMeta.icon"
                        class="mb-2 size-11 rounded-[10px] bg-contain bg-center bg-no-repeat"
                        :style="{backgroundImage: `url(${drillAppMeta.icon})`}"
                    />
                    <EmptyIcon v-else class="py-1 text-[44px]" />
                    <template v-if="searching">
                        <span class="text-[15px] font-medium">{{ $L('正在拼命搜索...') }}</span>
                        <span class="max-w-full truncate opacity-80">{{ $L('正在查找跟「(*)」相关的结果', shortKey) }}</span>
                    </template>
                    <template v-else-if="!keyword.trim()">
                        <template v-if="drillAppMeta">
                            <span class="text-[15px] font-medium">{{ $L('在「(*)」内搜索', drillAppMeta.name) }}</span>
                            <span class="mt-0.5 max-w-75 text-[13px] text-text-3">{{ $L('输入关键词后仅搜索该应用') }}</span>
                        </template>
                        <span v-else class="max-w-75 break-all opacity-80">{{ $L('请输入关键字搜索') }}</span>
                    </template>
                    <template v-else>
                        <span class="text-[15px] font-medium">{{ $L('暂无相关结果') }}</span>
                        <span class="max-w-full truncate opacity-80">
                            {{ drillAppMeta ? $L('在「(*)」中未搜到「(*)」', drillAppMeta.name, shortKey) : $L('未搜到跟「(*)」相关的结果', shortKey) }}
                        </span>
                    </template>
                </div>
                <ul v-for="group in groups" :key="group.type" class="p-2.5" :class="page && 'first:mt-1'">
                    <li v-if="!action && !drillAppId" class="sticky -top-px z-9 flex items-center justify-between bg-surface px-3 py-2">
                        <span class="flex items-center gap-1.5">
                            <span>{{ group.translated ? group.name : $L(group.name) }}</span>
                            <span v-if="group.contextApp" class="rounded-full bg-fill px-1.5 py-0.5 text-[11px] leading-none text-text-3">{{ $L('当前应用') }}</span>
                        </span>
                        <button v-if="group.more" type="button" class="cursor-pointer text-[12px] text-primary" @click="selectTag(group.type)">{{ $L('查看全部') }}</button>
                    </li>
                    <li
                        v-for="item in group.items"
                        :key="item.uid"
                        class="group/row flex cursor-pointer items-start rounded-lg p-3 transition-colors duration-150 hover:bg-fill-hover touch:active:bg-fill"
                        :class="activeKey === itemKey(item) && 'bg-fill-hover'"
                        :data-search-active="activeKey === itemKey(item) || undefined"
                        @mouseenter="!touch && (activeKey = itemKey(item))"
                        @click="open(item, $event.metaKey || $event.ctrlKey)"
                    >
                        <span class="m-0.5 flex size-9.5 shrink-0">
                            <span v-if="item.icon.kind === 'app'" class="relative flex size-full items-center justify-center">
                                <div
                                    class="size-9 bg-contain bg-center bg-no-repeat"
                                    :style="item.icon.icon ? {backgroundImage: `url(${item.icon.icon})`} : undefined"
                                />
                                <span v-if="(item.icon.badgeCount ?? 0) > 0 || item.icon.badgeDot" class="absolute -top-1 -right-1 flex">
                                    <DooBadge v-if="(item.icon.badgeCount ?? 0) > 0" size="small" :count="item.icon.badgeCount!" />
                                    <DooBadge v-else-if="item.icon.badgeDot" size="small" dot />
                                </span>
                            </span>
                            <FileIcon v-else-if="item.icon.kind === 'file'" :type="item.icon.fileType" :share="item.icon.share" class="size-full" />
                            <UserAvatar v-else-if="item.icon.kind === 'user'" :userid="item.icon.userid" :size="38" />
                            <DialogAvatar v-else-if="item.icon.kind === 'dialog'" :avatar="item.icon.avatar" :group-type="item.icon.groupType" :person="item.icon.person" :size="38" />
                            <DialogAvatar v-else :group-type="item.icon.kind" :size="38" />
                        </span>
                        <div class="ml-3 min-w-0 flex-1">
                            <div class="flex items-center justify-between">
                                <span class="min-w-0 flex-1 truncate font-medium">{{ item.title }}</span>
                                <span v-if="item.activity" class="shrink-0 pl-6 text-text-3/70" :title="item.activity">{{ formatActivity(item.activity) }}</span>
                            </div>
                            <div v-if="item.tags.length > 0 || item.desc" class="line-clamp-2 pt-0.5 break-all">
                                <span
                                    v-for="(tag, index) in item.tags"
                                    :key="index"
                                    class="mr-1.5 rounded-sm px-1 py-0.5 text-[12px] break-keep text-on-accent"
                                    :class="TAG_TONES[tag.tone]"
                                >{{ tag.name }}</span>
                                <span class="text-[13px] text-text-3/70">{{ item.desc }}</span>
                            </div>
                        </div>
                        <button
                            v-if="canDrillItem(item)"
                            type="button"
                            class="ml-2 shrink-0 cursor-pointer self-center rounded-md bg-fill px-2.5 py-1 text-[12px] text-text-2 transition-colors duration-150 group-hover/row:bg-primary-soft group-hover/row:text-primary-text hover:bg-primary-soft-hover"
                            @click.stop="onDrillIntoApp(item.raw.micro!.id)"
                        >
                            {{ $L('搜应用内') }}
                        </button>
                    </li>
                </ul>
                <div
                    v-if="showOnDemandSection"
                    class="mx-4 mb-4"
                    :class="items.length === 0 ? 'pt-1 text-center' : 'mt-1 border-t border-separator pt-3'"
                >
                    <div class="text-text-3" :class="page ? 'mb-2.5 text-[12.5px]' : 'mb-2 text-[12px]'">
                        {{ allOnDemandChecked
                            ? $L('已搜索全部(*)个支持搜索的应用', totalOnDemandCount)
                            : (items.length === 0 ? $L('继续在应用中搜索') : $L('在应用中继续搜索')) }}
                    </div>
                    <div class="flex flex-wrap" :class="[page ? 'gap-2' : 'gap-1.5', items.length === 0 && 'justify-center']">
                        <button
                            v-for="pill in visibleOnDemandPills"
                            :key="pill.provider.type"
                            type="button"
                            class="inline-flex items-center rounded-full transition-colors duration-150"
                            :class="[
                                page ? 'h-9 gap-1.75 pr-3.5 pl-2.25 text-[13.5px]' : 'h-7.5 gap-1.5 pr-2.75 pl-2 text-[12.5px] pointer-coarse:h-9 pointer-coarse:gap-1.75 pointer-coarse:pr-3.5 pointer-coarse:pl-2.25 pointer-coarse:text-[13.5px]',
                                pill.status === 'loaded' && pill.count > 0
                                    ? 'cursor-pointer bg-primary-soft text-primary-text hover:bg-primary-soft-hover'
                                    : pill.status === 'loaded' && pill.count === 0
                                        ? 'cursor-default bg-fill-hover text-text-4'
                                        : 'cursor-pointer bg-fill text-text hover:bg-primary-soft hover:text-primary-text',
                            ]"
                            :disabled="pill.status === 'loading' || batchProgress.active"
                            @click="searchOnDemand(pill.provider.type)"
                        >
                            <i
                                v-if="pill.status === 'loading'"
                                class="shrink-0 animate-spin-fast rounded-full border-2 border-current border-r-transparent"
                                :class="page ? 'size-3.5' : 'size-3.25 pointer-coarse:size-3.5'"
                            />
                            <span
                                v-else-if="pill.provider.icon"
                                class="shrink-0 bg-contain bg-center bg-no-repeat"
                                :class="page ? 'size-5 rounded-[6px]' : 'size-4.25 rounded-[5px] pointer-coarse:size-5 pointer-coarse:rounded-[6px]'"
                                :style="{backgroundImage: `url(${pill.provider.icon})`}"
                            />
                            <span>{{ pill.provider.name }}</span>
                            <span v-if="pill.status === 'loaded'" class="opacity-85" :class="page ? 'text-[12px]' : 'text-[11px] pointer-coarse:text-[12px]'">
                                {{ pill.count > 0 ? $L('(*)条', pill.count) : $L('无') }}
                            </span>
                        </button>
                        <button
                            v-if="hasMoreOnDemand && !moreAppsOpen"
                            type="button"
                            class="gap-1"
                            :class="[ACTION_PILL_BASE, ACTION_PILL_SIZE]"
                            @click="moreAppsOpen = true"
                        >
                            <span>{{ $L('更多 ((*))', onDemandPills.length - ON_DEMAND_TOP_LIMIT) }}</span>
                            <DooIcon :icon="ChevronDown" :class="page ? 'text-[13px]' : 'text-[12px]'" />
                        </button>
                        <button
                            v-if="showSearchAllOnDemand"
                            type="button"
                            class="gap-1.5"
                            :class="[ACTION_PILL_BASE, ACTION_PILL_SIZE]"
                            :disabled="batchProgress.active"
                            @click="searchAllOnDemand"
                        >
                            <i
                                v-if="batchProgress.active"
                                class="shrink-0 animate-spin-fast rounded-full border-2 border-current border-r-transparent"
                                :class="page ? 'size-3.5' : 'size-3.25 pointer-coarse:size-3.5'"
                            />
                            <DooIcon v-else :icon="Search" :class="page ? 'text-[14px]' : 'text-[13px]'" />
                            <span>
                                {{ batchProgress.active
                                    ? $L('搜索中 ((*)/(*))...', batchProgress.done, batchProgress.total)
                                    : $L('搜索全部应用') }}
                            </span>
                        </button>
                        <button
                            v-if="hasMoreOnDemand && moreAppsOpen"
                            type="button"
                            class="gap-1"
                            :class="[ACTION_PILL_BASE, ACTION_PILL_SIZE]"
                            @click="moreAppsOpen = false"
                        >
                            <span>{{ $L('收起') }}</span>
                            <DooIcon :icon="ChevronUp" :class="page ? 'text-[13px]' : 'text-[12px]'" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
