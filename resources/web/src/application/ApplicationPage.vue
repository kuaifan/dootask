<script setup lang="ts">
/**
 * 应用中心（/manage/application）
 * - 分「收藏」「常用」「管理员」三区：收藏非空时置顶于常用上方且保留原卡片在常用内；微应用和工作报告带角标
 * - 常用区超过阈值（12 个）自动出现业务分类筛选：桌面端为无边框柔底胶囊条，移动端收进常用右侧切换按钮 + 系统原生底部弹窗
 * - 右上角更多：调整排序 / 退出排序、移动端管理收藏；管理员多出自定义应用菜单
 * - 排序模式：各分区内拖动，保存后仅自己可见（users/appsort）；排序中装 / 卸应用时合并到当前顺序
 * - 群接龙 / 群投票先选群组，打开会话后弹创建窗口；扫一扫只在 App 里有
 */
import {computed, nextTick, onActivated, onMounted, reactive, ref, useTemplateRef, watch} from 'vue'
import {ChevronDown, Ellipsis, Move, Search, Star} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {openWindow} from '@/app/open'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {useAppBadgeStore} from '@/microapp/badges'
import type {MicroAppMenu} from '@/microapp/menus'
import {useMicroAppStore} from '@/microapp/store'
import {isApp} from '@/platform/env'
import {hideKeyboard, setKeyboardAvoid} from '@/platform/keyboard'
import AppPushSetting from '@/setting/admin/AppPushSetting.vue'
import EmailSetting from '@/setting/admin/EmailSetting.vue'
import LdapSetting from '@/setting/admin/LdapSetting.vue'
import {useBadgeStore} from '@/shell/badges'
import {shellOpenNative} from '@/shared-webview/shell'
import {runCommand} from '@/shell/commands'
import LargeHeader from '@/shell/mobile/LargeHeader.vue'
import {useFunctionsStore} from '@/system/functions'
import EmptyIcon from '@/ui/EmptyIcon.vue'
import {dialog} from '@/ui/dialog'
import type {DropdownEntry, DropdownOption} from '@/ui/dropdown'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import type {SelectKey} from '@/user/select/items'
import {useUserStore} from '@/user/store'
import {
    applySavedOrder,
    buildCategoryFilters,
    CARD_GROUPS,
    CATEGORY_BAR_THRESHOLD,
    collectCards,
    collectFavoriteCards,
    filterCardsByCategory,
    mergeCards,
    sortChanged,
    sortPayload,
    systemCards,
    type AppCard,
    type AppCategoryKey,
    type CardGroup,
    type CardSorts,
} from './cards'
import CustomMenuModal from './CustomMenuModal.vue'
import {openGlobalSystemCard, systemCardIcon} from './open'
import {currentHost, openScanner, parseScan} from './scan'
import {filterAppCards} from './search'
import {useAppSortStore} from './sorts'

defineOptions({name: 'ApplicationPage'})

usePageTitle(() => $L('应用'))

const user = useUserStore()
const functions = useFunctionsStore()
const microApps = useMicroAppStore()
const appBadges = useAppBadgeStore()
const badges = useBadgeStore()
const appSortStore = useAppSortStore()

/* ---------- 卡片 ---------- */

/** 窄屏（≤ 510）改为图标在上、无底色的居中排列 */
const CARD_CLASS = 'group/card relative flex cursor-pointer items-center gap-3 rounded-lg border border-transparent bg-fill-hover p-3 transition-colors hover:bg-fill max-[510px]:flex-col max-[510px]:gap-2 max-[510px]:bg-transparent max-[510px]:p-0 max-[510px]:hover:bg-transparent'
const CARD_SORTING_CLASS = 'cursor-move! border-dashed border-primary max-[510px]:p-1'
const CARD_ACTIVE_CLASS = 'bg-fill ring-2 ring-primary'
const LABEL_CLASS = 'min-w-0 flex-1 truncate text-sm text-text max-[510px]:w-full max-[510px]:text-center max-[510px]:text-[13px]'
const pageEl = useTemplateRef<HTMLElement>('pageEl')

const systems = computed(() => systemCards({
    enabled: name => functions.enabled(name),
    isAdmin: user.isAdmin,
    portrait: windowState.portrait,
    app: isApp,
}))

const defaults = computed<Record<CardGroup, AppCard[]>>(() => ({
    base: collectCards(microApps.applicationMenus, systems.value, 'base'),
    admin: collectCards(microApps.adminMenus, systems.value, 'admin'),
}))

const display = computed<Record<CardGroup, AppCard[]>>(() => ({
    base: applySavedOrder(defaults.value.base, appSortStore.sorts.base),
    admin: applySavedOrder(defaults.value.admin, appSortStore.sorts.admin),
}))

const favoriteCards = computed(() => collectFavoriteCards(display.value.base, appSortStore.sorts.favorites))

onMounted(() => {
    void appSortStore.load()
})
onActivated(() => {
    void microApps.refresh()
    void appSortStore.load()
})

/* ---------- 搜索、分类筛选、收藏管理与排序 ---------- */

const keyword = ref('')
const activeCategory = ref<AppCategoryKey | 'all'>('all')
const editingFavorites = ref(false)
const sorting = ref(false)
const sortFavorites = reactive<AppCard[]>([])
const sortLists = reactive<Record<CardGroup, AppCard[]>>({base: [], admin: []})
let sortInitial: CardSorts = {favorites: [], base: [], admin: []}
const sortableRef = useSortable({disabled: () => !sorting.value})

const searching = computed(() => !sorting.value && !!keyword.value.trim())
const filtered = computed<Record<CardGroup, AppCard[]>>(() => ({
    base: filterAppCards(display.value.base, keyword.value),
    admin: filterAppCards(display.value.admin, keyword.value),
}))

const categoryFilters = computed(() => buildCategoryFilters(display.value.base))
const showCategoryBar = computed(() => (
    !searching.value
    && !sorting.value
    && display.value.base.length > CATEGORY_BAR_THRESHOLD
    && categoryFilters.value.length > 1
))

watch(categoryFilters, list => {
    if (activeCategory.value !== 'all' && !list.some(item => item.key === activeCategory.value)) {
        activeCategory.value = 'all'
    }
})

watch(() => windowState.portrait, portrait => {
    if (!portrait) {
        editingFavorites.value = false
    }
})

const activeCategoryLabel = computed(() => (
    activeCategory.value === 'all'
        ? $L('全部')
        : (categoryFilters.value.find(item => item.key === activeCategory.value)?.label ?? $L('全部'))
))

const desktopCategoryTabs = computed(() => [
    {key: 'all' as const, label: $L('全部'), count: display.value.base.length},
    ...categoryFilters.value,
])

const categoryDropdownItems = computed<DropdownEntry[]>(() => [
    {group: $L('按分类筛选')},
    ...desktopCategoryTabs.value.map(item => ({
        label: item.label,
        hint: String(item.count),
        command: item.key,
        checked: activeCategory.value === item.key,
    })),
])

function onCategoryCommand(command: DropdownOption['command']) {
    if (typeof command === 'string') {
        activeCategory.value = command as AppCategoryKey | 'all'
    }
}

const shownBase = computed(() => {
    if (sorting.value) {
        return sortLists.base
    }
    if (searching.value) {
        return filtered.value.base
    }
    if (showCategoryBar.value && activeCategory.value !== 'all') {
        return filterCardsByCategory(display.value.base, activeCategory.value)
    }
    return display.value.base
})

const shownAdmin = computed(() => sorting.value ? sortLists.admin : filtered.value.admin)
const shownFavorites = computed(() => sorting.value ? sortFavorites : favoriteCards.value)

interface AppSection {
    id: 'favorites' | CardGroup
    title: string
    cards: AppCard[]
    sortList: AppCard[]
    allowFavorite: boolean
    inBase: boolean
}

const sections = computed<AppSection[]>(() => {
    const list: AppSection[] = []
    if (!searching.value && shownFavorites.value.length > 0) {
        list.push({
            id: 'favorites',
            title: $L('收藏'),
            cards: shownFavorites.value,
            sortList: sortFavorites,
            allowFavorite: true,
            inBase: false,
        })
    }
    if (!searching.value || shownBase.value.length > 0) {
        list.push({
            id: 'base',
            title: $L('常用'),
            cards: shownBase.value,
            sortList: sortLists.base,
            allowFavorite: true,
            inBase: true,
        })
    }
    if (shownAdmin.value.length > 0) {
        list.push({
            id: 'admin',
            title: $L('管理员'),
            cards: shownAdmin.value,
            sortList: sortLists.admin,
            allowFavorite: false,
            inBase: false,
        })
    }
    return list
})

const showSectionTitle = computed(() => (
    sections.value.length > 1
    || showCategoryBar.value
    || (searching.value && display.value.admin.length > 0)
))
const searchEmpty = computed(() => searching.value && sections.value.length === 0)
const hasChanges = computed(() => sorting.value && sortChanged(sortLists, sortInitial, sortFavorites.map(card => card.key)))

const searchCards = computed(() => searching.value ? sections.value.flatMap(section => section.cards) : [])
const activeIndex = ref(0)
const activeCardKey = computed(() => searching.value ? (searchCards.value[activeIndex.value]?.key ?? '') : '')

watch([keyword, () => searchCards.value.map(card => card.key).join('\0')], () => {
    activeIndex.value = 0
})

function moveActive(delta: 1 | -1) {
    const total = searchCards.value.length
    if (total === 0) {
        return
    }
    activeIndex.value = (activeIndex.value + delta + total) % total
    void nextTick(() => {
        pageEl.value?.querySelector<HTMLElement>('[data-app-active]')?.scrollIntoView({block: 'nearest'})
    })
}

function onSearchKeydown(event: KeyboardEvent) {
    if (event.isComposing) {
        return
    }
    if (event.key === 'Escape') {
        if (keyword.value) {
            event.preventDefault()
            keyword.value = ''
        }
        return
    }
    if (!searching.value || searchCards.value.length === 0) {
        return
    }
    if (event.key === 'ArrowDown') {
        event.preventDefault()
        moveActive(1)
    } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        moveActive(-1)
    }
}

function openActiveResult(event?: Event) {
    if (windowState.portrait) {
        hideKeyboard()
    }
    if (!searching.value) {
        return
    }
    const target = searchCards.value[activeIndex.value] ?? searchCards.value[0]
    if (!target) {
        return
    }
    const ke = event instanceof KeyboardEvent ? event : null
    openCard(target, false, !!(ke?.metaKey || ke?.ctrlKey))
}

function fillSortLists(source: Record<CardGroup, AppCard[]>) {
    CARD_GROUPS.forEach(group => sortLists[group].splice(0, sortLists[group].length, ...source[group]))
}

async function enterSort() {
    keyword.value = ''
    editingFavorites.value = false
    if (!appSortStore.loaded) {
        await appSortStore.load()
    }
    sortFavorites.splice(0, sortFavorites.length, ...favoriteCards.value)
    fillSortLists(display.value)
    sortInitial = {
        favorites: favoriteCards.value.map(card => card.key),
        base: display.value.base.map(card => card.key),
        admin: display.value.admin.map(card => card.key),
    }
    sorting.value = true
}

// 排序中卡片来源变了（装 / 卸应用、权限变化）：保留当前顺序合并；新卡片也记进初始顺序，不算作改动
watch([display, favoriteCards], ([source, favs]) => {
    if (!sorting.value) {
        return
    }
    const mergedFavs = mergeCards(sortFavorites, favs)
    const favKeys = new Set(mergedFavs.map(card => card.key))
    const keptFavs = sortInitial.favorites.filter(key => favKeys.has(key))
    sortInitial.favorites = [...keptFavs, ...[...favKeys].filter(key => !keptFavs.includes(key))]
    sortFavorites.splice(0, sortFavorites.length, ...mergedFavs)

    const merged = {base: mergeCards(sortLists.base, source.base), admin: mergeCards(sortLists.admin, source.admin)}
    CARD_GROUPS.forEach(group => {
        const keys = new Set(merged[group].map(card => card.key))
        const kept = sortInitial[group].filter(key => keys.has(key))
        sortInitial[group] = [...kept, ...[...keys].filter(key => !kept.includes(key))]
    })
    fillSortLists(merged)
})

function restoreDefault() {
    fillSortLists(defaults.value)
}

async function saveSort() {
    if (!hasChanges.value) {
        sorting.value = false
        return
    }
    const sorts = sortPayload(sortLists, defaults.value, sortFavorites.map(card => card.key))
    try {
        const msg = await appSortStore.save(sorts)
        sorting.value = false
        toast.success(msg || $L('保存成功'))
    } catch (error) {
        alertApiError(error)
    }
}

async function onToggleFavorite(card: AppCard) {
    const favorited = await appSortStore.toggleFavorite(card.key)
    if (favorited !== null) {
        toast.success(favorited ? $L('已收藏') : $L('已取消收藏'))
    }
}

/* ---------- 右上角更多 ---------- */

const customMenuOpen = ref(false)

const actionMenu = computed<DropdownOption[]>(() => [
    ...windowState.portrait && !sorting.value
        ? [{label: editingFavorites.value ? $L('完成') : $L('管理收藏'), command: 'toggleEditFavorites'}]
        : [],
    sorting.value ? {label: $L('退出排序'), command: 'cancelSort'} : {label: $L('调整排序'), command: 'sort'},
    ...user.isAdmin ? [{label: $L('自定义应用菜单'), command: 'customMenu', divided: true}] : [],
])

function onAction(command: DropdownOption['command']) {
    if (command === 'toggleEditFavorites') {
        editingFavorites.value = !editingFavorites.value
    } else if (command === 'sort') {
        void enterSort()
    } else if (command === 'cancelSort') {
        sorting.value = false
    } else if (command === 'customMenu') {
        customMenuOpen.value = true
    }
}

/* ---------- 卡片点击 ---------- */

const exportMenu = computed<DropdownOption[]>(() => [
    {label: $L('导出任务统计'), command: 'task'},
    {label: $L('导出超期任务'), command: 'overdue'},
    ...functions.enabled('checkin') ? [{label: $L('导出签到数据'), command: 'checkin'}] : [],
])

function onExport(command: DropdownOption['command']) {
    if (command === 'task') {
        runCommand('export.task')
    } else if (command === 'overdue') {
        runCommand('export.overdue')
    } else if (command === 'checkin') {
        runCommand('export.checkin')
    }
}

function microBadge(menu: MicroAppMenu) {
    return appBadges.badge(menu.id, menu.key ?? '')
}

/** newWindow：⌘ / Ctrl + 点击，应用直接在独立窗口打开 */
function openCard(card: AppCard, fromBadge = false, newWindow = false, allowFavorite = false) {
    if (sorting.value) {
        return
    }
    if (windowState.portrait && editingFavorites.value) {
        if (allowFavorite) {
            void onToggleFavorite(card)
        }
        return
    }
    if (card.kind === 'micro') {
        runCommand('microapp.open', {id: card.menu.id, key: card.menu.key, newWindow})
        return
    }
    if (openGlobalSystemCard(card.system.value, {reportFromBadge: fromBadge})) {
        return
    }
    switch (card.system.value) {
        case 'word-chain':
        case 'vote':
            selectGroup(card.system.value)
            break
        case 'scan':
            openScanner(onScan)
            break
        case 'ldap':
        case 'mail':
        case 'appPush':
            adminSetting.value = card.system.value
            break
    }
}

/* ---------- 管理员设置抽屉：LDAP、邮件通知、APP 推送 ---------- */

type AdminSetting = 'ldap' | 'mail' | 'appPush'

const adminSetting = ref<AdminSetting | null>(null)
/** 关闭动画期间仍显示刚才的内容 */
const adminSettingShown = ref<AdminSetting>('ldap')

watch(adminSetting, value => {
    if (value) {
        adminSettingShown.value = value
    }
})

const adminSettingOpen = computed({
    get: () => adminSetting.value !== null,
    set: value => {
        if (!value) {
            adminSetting.value = null
        }
    },
})

/* ---------- 群接龙 / 群投票 ---------- */

const selectOpen = ref(false)
const selectValue = ref<SelectKey[]>([])
const selectType = ref<'word-chain' | 'vote'>('word-chain')

function selectGroup(type: 'word-chain' | 'vote') {
    // App 竖屏：原生选群，选好后进该群的原生会话页并直接弹出发起投票 / 接龙
    if (shellOpenNative('groupPick', {compose: type === 'word-chain' ? 'wordChain' : 'vote'})) {
        return
    }
    selectType.value = type
    selectValue.value = []
    selectOpen.value = true
}

async function beforeSelectSubmit(keys: SelectKey[]): Promise<boolean> {
    const dialogId = Number(String(keys[0] ?? '').replace('d:', ''))
    if (!dialogId) {
        toast.error($L('请选择对话或成员'))
        return false
    }
    runCommand('dialog.open', dialogId)
    await new Promise(resolve => setTimeout(resolve, 300))
    if (selectType.value === 'word-chain') {
        runCommand('dialog.wordChain', {dialogId, msgId: 0})
    } else {
        runCommand('dialog.vote', dialogId)
    }
    return true
}

/* ---------- 扫一扫 ---------- */

const scanLoginOpen = ref(false)
const scanLoginCode = ref('')
const scanLoginLoading = ref(false)

function onScan(text: string) {
    const result = parseScan(text, currentHost())
    switch (result.kind) {
        case 'login':
            scanLoginCode.value = result.code
            scanLoginOpen.value = true
            break
        case 'login-mismatch':
            void dialog.warning({
                title: $L('扫码登录'),
                content: [
                    $L('请确认扫码的服务器与当前服务器一致'),
                    `${$L('二维码服务器')}: ${result.host}`,
                    `${$L('当前服务器')}: ${result.current}`,
                ].join('<br>'),
            })
            break
        case 'url':
            openWindow(result.url)
            break
        case 'text':
            void dialog.info({title: $L('扫描结果'), content: result.text})
            break
    }
}

async function confirmScanLogin() {
    scanLoginLoading.value = true
    try {
        const {msg} = await get('users/login/qrcode', {type: 'login', code: scanLoginCode.value})
        scanLoginOpen.value = false
        toast.success(msg)
    } catch (error) {
        alertApiError(error)
    } finally {
        scanLoginLoading.value = false
    }
}
</script>

<template>
    <div
        ref="pageEl"
        class="relative flex h-full w-full flex-col overflow-y-auto"
        :class="windowState.portrait ? 'bg-mobile-page [--mobile-header-bg:var(--color-mobile-page)]' : 'bg-canvas'"
    >
        <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
        <div v-if="!windowState.portrait" class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
        <LargeHeader v-if="windowState.portrait" :title="$L('应用')">
            <template #right>
                <DooDropdown :items="actionMenu" placement="bottom-end" @command="onAction">
                    <button type="button" class="flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-fill text-[18px] text-text-2" :aria-label="$L('更多')">
                        <DooIcon :icon="Ellipsis" />
                    </button>
                </DooDropdown>
            </template>
            <form v-if="!sorting" class="px-4 pt-3" action="javascript:void(0)" @submit.prevent="openActiveResult">
                <div class="flex h-9 items-center overflow-hidden rounded-[10px] bg-fill px-1.5">
                    <div class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[16px] text-text-3">
                        <DooIcon :icon="Search" />
                    </div>
                    <DooInput
                        v-model="keyword"
                        class="flex-1 px-2"
                        type="search"
                        plain
                        clearable
                        :placeholder="$L('搜索应用')"
                        @focus="setKeyboardAvoid(false)"
                        @blur="setKeyboardAvoid(true)"
                        @keydown="onSearchKeydown"
                    />
                </div>
            </form>
        </LargeHeader>
        <div v-else class="titlebar-area mx-8 mt-8 mb-6 flex shrink-0 items-center gap-3">
            <h1 class="flex-1 truncate text-[28px] font-semibold text-text">{{ $L('应用') }}</h1>
            <DooInput
                v-if="!sorting"
                v-model="keyword"
                type="search"
                class="titlebar-no-drag w-40! [--input-padding:14px] [--input-radius:16px]"
                :placeholder="$L('搜索应用')"
                clearable
                @enter="openActiveResult"
                @keydown="onSearchKeydown"
            >
                <template #suffix><DooIcon :icon="Search" /></template>
            </DooInput>
            <DooDropdown :items="actionMenu" placement="bottom-end" @command="onAction">
                <DooButton :icon="Ellipsis" :aria-label="$L('更多')" />
            </DooDropdown>
        </div>

        <div :class="windowState.portrait ? 'px-4 pt-4 pb-6' : 'px-8 pb-8'" @touchstart.passive="hideKeyboard">
            <div v-if="sorting" class="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-primary px-4 py-3">
                <div class="flex min-w-0 flex-1 items-center gap-2 text-text-2">
                    <DooIcon class="shrink-0 text-primary" :icon="Move" />
                    <span>{{ $L('拖动卡片调整顺序，保存后仅自己可见') }}</span>
                </div>
                <div class="flex shrink-0 gap-2">
                    <DooButton @click="sorting = false">{{ $L('取消') }}</DooButton>
                    <DooButton @click="restoreDefault">{{ $L('恢复默认') }}</DooButton>
                    <DooButton type="primary" :disabled="!hasChanges" :loading="appSortStore.saving" @click="saveSort">{{ $L('保存') }}</DooButton>
                </div>
            </div>

            <div
                v-else-if="windowState.portrait && editingFavorites"
                class="mb-4 flex items-center justify-between gap-2 rounded-[10px] bg-primary-soft px-3 py-2 text-[12.5px] text-primary-text"
            >
                <span>{{ $L('点击应用卡片收藏或取消收藏') }}</span>
                <button
                    type="button"
                    class="shrink-0 cursor-pointer rounded-md bg-primary px-3 py-1 text-[12px] font-medium text-on-accent active:opacity-80"
                    @click="editingFavorites = false"
                >
                    {{ $L('完成') }}
                </button>
            </div>

            <div v-if="searchEmpty" class="flex flex-col items-center justify-center py-16 text-center leading-[1.6]">
                <EmptyIcon class="py-1 text-[44px]" />
                <span class="text-[15px] font-medium text-text">{{ $L('暂无相关应用') }}</span>
                <DooButton class="mt-4" @click="keyword = ''">{{ $L('清空搜索') }}</DooButton>
            </div>

            <template v-for="section in sections" :key="section.id">
                <div v-if="showSectionTitle" class="mt-6 mb-3.5 flex items-center justify-between gap-2 first:mt-0">
                    <span class="min-w-0 truncate text-[15px] font-medium text-text">{{ section.title }}</span>
                    <DooDropdown
                        v-if="windowState.portrait && !sorting && !searching && section.id === 'base' && showCategoryBar"
                        :items="categoryDropdownItems"
                        placement="bottom-end"
                        @command="onCategoryCommand"
                    >
                        <button
                            type="button"
                            class="inline-flex h-7 cursor-pointer select-none items-center justify-center gap-1 rounded-full px-2.5 text-[13px] leading-none transition-colors active:bg-fill-button"
                            :class="activeCategory !== 'all' ? 'bg-primary-soft font-medium text-primary-text' : 'bg-fill text-text-2'"
                        >
                            <span class="[text-box-trim:trim-both] [text-box-edge:cap_alphabetic]">{{ activeCategoryLabel }}</span>
                            <DooIcon :icon="ChevronDown" class="text-[13px]" />
                        </button>
                    </DooDropdown>
                </div>

                <div
                    v-if="section.id === 'base' && showCategoryBar && !windowState.portrait"
                    class="mb-4 flex flex-wrap items-center gap-2"
                >
                    <button
                        v-for="cat in desktopCategoryTabs"
                        :key="cat.key"
                        type="button"
                        class="inline-flex h-[30px] shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 rounded-full px-3 text-[13px] leading-none transition-colors"
                        :class="activeCategory === cat.key ? 'bg-primary font-medium text-on-accent' : 'bg-fill text-text-2 hover:bg-fill-button hover:text-text'"
                        @click="activeCategory = cat.key"
                    >
                        <span class="[text-box-trim:trim-both] [text-box-edge:cap_alphabetic]">{{ cat.label }}</span>
                        <span class="text-[11px] leading-none tabular-nums opacity-70 [text-box-trim:trim-both] [text-box-edge:cap_alphabetic]">{{ cat.count }}</span>
                    </button>
                </div>

                <div
                    :ref="sortableRef(section.sortList)"
                    class="grid grid-cols-4 gap-4 max-[510px]:gap-x-2 max-[510px]:gap-y-5 min-[1600px]:grid-cols-8"
                >
                    <div
                        v-for="card in section.cards"
                        :key="card.key"
                        class="min-w-0"
                    >
                        <DooDropdown
                            v-if="card.kind === 'system' && card.system.value === 'exportManage'"
                            :items="exportMenu"
                            :disabled="sorting || (windowState.portrait && editingFavorites)"
                            block
                            placement="bottom-start"
                            @command="onExport"
                        >
                            <div
                                :class="[CARD_CLASS, sorting && CARD_SORTING_CLASS, activeCardKey === card.key && CARD_ACTIVE_CLASS]"
                                :data-app-active="activeCardKey === card.key || undefined"
                            >
                                <img class="size-10 shrink-0" :src="systemCardIcon(card.system.icon)" alt="">
                                <p :class="LABEL_CLASS">{{ card.system.label }}</p>
                            </div>
                        </DooDropdown>
                        <div
                            v-else
                            :class="[CARD_CLASS, sorting && CARD_SORTING_CLASS, activeCardKey === card.key && CARD_ACTIVE_CLASS]"
                            :data-app-active="activeCardKey === card.key || undefined"
                            @click="openCard(card, false, $event.metaKey || $event.ctrlKey, section.allowFavorite)"
                        >
                            <div class="relative size-10 shrink-0">
                                <div
                                    v-if="card.kind === 'micro'"
                                    class="size-full bg-contain bg-center bg-no-repeat"
                                    :style="{backgroundImage: `url(${card.menu.icon})`}"
                                />
                                <img v-else class="size-full" :src="systemCardIcon(card.system.icon)" alt="">
                                <div
                                    v-if="windowState.portrait && editingFavorites && section.allowFavorite"
                                    class="absolute -top-1.5 -right-1.5 flex size-5.5 items-center justify-center rounded-full bg-surface shadow-sm"
                                    :class="appSortStore.isFavorite(card.key) ? 'text-warning' : 'text-text-4'"
                                >
                                    <DooIcon :icon="Star" :fill="appSortStore.isFavorite(card.key)" class="text-[12px]" />
                                </div>
                                <div v-else-if="!sorting" class="absolute -top-2 -right-2 flex">
                                    <template v-if="card.kind === 'micro'">
                                        <DooBadge v-if="microBadge(card.menu).count > 0" :count="microBadge(card.menu).count" />
                                        <DooBadge v-else-if="microBadge(card.menu).dot" dot />
                                    </template>
                                    <DooBadge
                                        v-else-if="card.system.value === 'report' && badges.report > 0"
                                        :count="badges.report"
                                        @click.stop="openCard(card, true)"
                                    />
                                </div>
                            </div>
                            <p :class="[LABEL_CLASS, !windowState.portrait && section.allowFavorite && !sorting && 'pr-5']">
                                {{ card.kind === 'micro' ? card.menu.label : card.system.label }}
                            </p>
                            <button
                                v-if="!windowState.portrait && section.allowFavorite && !sorting"
                                type="button"
                                class="absolute top-1.5 right-1.5 flex size-6 cursor-pointer items-center justify-center rounded-md text-[14px] transition-[opacity,background-color,color] hover:bg-fill-button hover:text-warning focus-visible:opacity-100"
                                :class="appSortStore.isFavorite(card.key)
                                    ? (section.inBase ? 'text-warning opacity-60 group-hover/card:opacity-100' : 'text-warning opacity-0 group-hover/card:opacity-100')
                                    : 'text-text-4 opacity-0 group-hover/card:opacity-100'"
                                :title="appSortStore.isFavorite(card.key) ? $L('取消收藏') : $L('收藏')"
                                :aria-label="appSortStore.isFavorite(card.key) ? $L('取消收藏') : $L('收藏')"
                                @click.stop="onToggleFavorite(card)"
                            >
                                <DooIcon :icon="Star" :fill="appSortStore.isFavorite(card.key)" />
                            </button>
                        </div>
                    </div>
                </div>
            </template>
        </div>

        <CustomMenuModal v-if="user.isAdmin" v-model:open="customMenuOpen" />

        <DooDrawer v-if="user.isAdmin" v-model:open="adminSettingOpen" :size="700">
            <template #title>
                <template v-if="adminSettingShown === 'ldap'">{{ $L('LDAP 设置') }}</template>
                <template v-else-if="adminSettingShown === 'mail'">{{ $L('邮件通知') }}</template>
                <template v-else>{{ $L('APP 推送') }}</template>
            </template>
            <LdapSetting v-if="adminSettingShown === 'ldap'" />
            <EmailSetting v-else-if="adminSettingShown === 'mail'" />
            <AppPushSetting v-else />
        </DooDrawer>

        <UserSelectModal
            v-model:open="selectOpen"
            v-model:value="selectValue"
            :title="selectType === 'vote' ? $L('选择群组发起投票') : $L('选择群组发起接龙')"
            :multiple-max="1"
            :show-select-all="false"
            :before-submit="beforeSelectSubmit"
            only-group
            show-dialog
        />

        <DooModal v-model:open="scanLoginOpen" :title="$L('扫码登录')">
            <div class="py-4 text-center">
                <div class="text-[18px] font-medium text-text">{{ $L('你好，扫码确认登录') }}</div>
                <div class="mt-3 text-text-3">「{{ $L('为确保帐号安全，请确认是本人操作') }}」</div>
            </div>
            <template #footer>
                <DooButton @click="scanLoginOpen = false">{{ $L('取消登录') }}</DooButton>
                <DooButton type="primary" :loading="scanLoginLoading" @click="confirmScanLogin">{{ $L('确认登录') }}</DooButton>
            </template>
        </DooModal>
    </div>
</template>
