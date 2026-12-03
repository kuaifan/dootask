<script setup lang="ts">
/**
 * 选择会员弹窗
 * - 宽屏「来源 | 列表 | 已选」三栏，靠浅灰色块分区；弹窗变窄（容器查询）时右栏收进底部的已选头像串、左栏收进列表标题的下拉
 * - 窄屏（≤ 576）全屏：首页是入口（全部成员、按部门、按项目）+ 最近，逐级进入；返回手势先关浮层、再退回上一级
 * - 范围：不传 users / projectId / noProjectId / dialogId / onlyGroup 时可从最近、全部成员、部门、项目里选；
 *   传了只有一个列表（指定名单本地过滤，限定范围远程分页和搜索，onlyGroup 为最近会话里的群组）
 * - 选中值：成员为 userid，群组为 'd:会话ID'（showDialog 时最近和搜索里有群组）
 * - 键盘：↑↓ 移动、回车选择、退格（搜索框为空时）先高亮再移除最后一位、Cmd/Ctrl+回车确定；焦点不在搜索框时直接打字会进搜索框
 * - App 隐藏 AI 时不列出 AI 机器人
 * - App 竖屏时改开原生选择会员页（见 shared-webview/user-select），网页弹窗不显示，确定照常走 beforeSubmit、更新值、emit submit
 *
 * <UserSelectModal v-model:open="show" v-model:value="userids" :multiple-max="20" :title="$L('选择邀请成员')" />
 */
import {computed, nextTick, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {Building2, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Layers, LoaderCircle, Search, Users, X} from 'lucide-vue-next'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {useDialogStore} from '@/dialog/store'
import {openNativeUserSelect} from '@/shared-webview/user-select'
import {$L} from '@/i18n'
import {hideKeyboard} from '@/platform/keyboard'
import {modKey} from '@/platform/env'
import {useSystemStore} from '@/system/settings'
import {toast} from '@/ui/toast'
import {useNarrow} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import {isAiBotUser} from '@/user/bot'
import {ALL_MEMBERS_COLOR, BY_DEPT_COLOR, PROJECT_COLOR} from './colors'
import {useSelectData, type MemberKeys} from './data'
import {
    allSelected, canSubmit as hasChanges, flattenDepartments, isGroupKey, letterSections, matchRow, recentRows, toggleAll, toggleKey, userRow,
    type PickRow, type Row, type Section, type SelectOptions, type SelectKey, type SelectRules, type SelectWarning, type SourceRow, type ViewKey,
} from './items'
import SelectedItem from './SelectedItem.vue'
import SelectRow from './SelectRow.vue'
import SourceNav, {type NavEntry} from './SourceNav.vue'

const props = withDefaults(defineProps<SelectOptions>(), {
    multipleMax: 0,
    uncancelable: () => [],
    disabledChoice: () => [],
    users: null,
    projectId: 0,
    noProjectId: 0,
    dialogId: 0,
    showSelectAll: true,
})

const open = defineModel<boolean>('open', {default: false})
const value = defineModel<SelectKey[]>('value', {default: () => []})

const emit = defineEmits<{
    submit: [keys: SelectKey[]]
}>()

interface View {
    title: string
    meta?: string
    pill?: {keys: SelectKey[], complete: boolean, count: number} | null
    sections: Section[]
    letters?: boolean
}

const narrow = useNarrow()
const system = useSystemStore()
const dialogStore = useDialogStore()
const data = useSelectData({hideAiBot: () => system.appAiHidden})
const panel = useTemplateRef<HTMLElement>('panel')
const input = useTemplateRef<HTMLInputElement>('input')
const list = useTemplateRef<HTMLElement>('list')

const selects = ref<SelectKey[]>([])
const recents = shallowRef<PickRow[]>([])
const keyword = ref('')
/** 宽屏当前来源；窄屏的页面栈 */
const source = ref<ViewKey>('recent')
const pages = ref<ViewKey[]>(['home'])
const pageAnim = ref<'' | 'in' | 'back'>('')
const popover = ref<'' | 'source' | 'selected'>('')
const kbIndex = ref(-1)
const chipFocus = ref(false)
const submitting = ref(false)
/** 开的是原生选择页 */
const native = ref(false)

const key = computed(() => keyword.value.trim())
const searching = computed(() => key.value !== '')
const isWhole = computed(() => props.users === null && !props.projectId && !props.noProjectId && !props.dialogId && !props.onlyGroup)
const isSingle = computed(() => props.multipleMax === 1)
const rules = computed<SelectRules>(() => ({uncancelable: props.uncancelable, disabled: props.disabledChoice, max: props.multipleMax}))
const baseKey = computed<ViewKey>(() => props.users !== null ? 'users' : props.onlyGroup ? 'recent' : 'scope')
const viewKey = computed<ViewKey>(() => !isWhole.value ? baseKey.value : narrow.value ? pages.value.at(-1)! : source.value)

const localTitle = computed(() => props.title ?? $L('选择会员'))
const recentTitle = computed(() => props.showDialog ? $L('最近会话') : $L('最近联系'))
const localPlaceholder = computed(() => {
    if (props.placeholder !== undefined) {
        return props.placeholder
    }
    if (isWhole.value) {
        return props.showDialog ? $L('搜索成员、群组、部门或项目') : $L('搜索成员、部门或项目')
    }
    return $L('搜索')
})

const isLocked = (item: SelectKey) => props.uncancelable.includes(item)
const isDisabled = (item: SelectKey) => props.disabledChoice.includes(item)
const isMemberKey = (item: ViewKey) => item === 'all' || item === 'scope' || item.startsWith('dept:') || item.startsWith('proj:')

// —— 来源 ——
const departments = computed(() => data.departmentData.value ? flattenDepartments(data.departmentData.value, $L('默认部门')) : [])
const total = computed(() => data.departmentData.value?.total)

const sourceId = (item: string) => Number(item.slice(5))
const projectOf = (item: string) => data.projects.value?.find(project => project.id === sourceId(item))
const departmentOf = (item: string) => departments.value.find(dept => dept.id === sourceId(item))

/** 某个来源里已选的人数（部门要等成员取回才知道） */
function selectedIn(item: string): number {
    const ids = item.startsWith('proj:') ? projectOf(item)?.userid_list ?? [] : data.members.get(item)?.list.map(user => user.userid) ?? []
    return ids.filter(id => selects.value.includes(id)).length
}

const deptRows = computed<SourceRow[]>(() => departments.value.map(dept => ({
    type: 'source',
    key: `dept:${dept.id}`,
    name: dept.name,
    sub: $L('(*) 人', dept.count),
    count: dept.count,
    badge: selectedIn(`dept:${dept.id}`),
    icon: Building2,
    color: dept.color,
    level: dept.level,
})))

const projRows = computed<SourceRow[]>(() => (data.projects.value ?? []).map(project => ({
    type: 'source',
    key: `proj:${project.id}`,
    name: project.name,
    sub: $L('(*) 人', project.userid_list.length),
    count: project.userid_list.length,
    badge: selectedIn(`proj:${project.id}`),
    icon: Layers,
    color: PROJECT_COLOR,
    level: 0,
})))

const navEntries = computed<NavEntry[]>(() => {
    const entries: NavEntry[] = [
        {kind: 'nav', key: 'recent', name: recentTitle.value, icon: Clock},
        {kind: 'nav', key: 'all', name: $L('全部成员'), icon: Users, count: total.value},
    ]
    if (deptRows.value.length > 0) {
        entries.push({kind: 'title', title: $L('部门')}, ...deptRows.value.map(row => ({kind: 'nav' as const, key: row.key, name: row.name, color: row.color, level: row.level, badge: row.badge})))
    }
    if (projRows.value.length > 0) {
        entries.push({kind: 'title', title: $L('项目')}, ...projRows.value.map(row => ({kind: 'nav' as const, key: row.key, name: row.name, icon: Layers, badge: row.badge})))
    }
    return entries
})

/** 窄屏首页入口 */
const entries = computed(() => {
    const deptIds = departments.value.flatMap(dept => data.members.get(`dept:${dept.id}`)?.list.map(user => user.userid) ?? [])
    const projIds = (data.projects.value ?? []).flatMap(project => project.userid_list)
    const count = (ids: number[]) => selects.value.filter(item => ids.includes(item as number)).length
    return [
        {key: 'all' as const, name: $L('全部成员'), icon: Users, color: ALL_MEMBERS_COLOR, count: total.value, badge: 0},
        {key: 'depts' as const, name: $L('按部门'), icon: Building2, color: BY_DEPT_COLOR, badge: count(deptIds)},
        {key: 'projs' as const, name: $L('按项目'), icon: Layers, color: PROJECT_COLOR, badge: count(projIds)},
    ]
})

// —— 列表 ——
const usersRows = computed(() => (props.users ?? []).filter(user => !system.appAiHidden || !isAiBotUser(user)).map(userRow))

function pageTitle(item: ViewKey): string {
    switch (item) {
        case 'home':
        case 'users':
        case 'scope':
            return localTitle.value
        case 'recent':
            return isWhole.value ? recentTitle.value : localTitle.value
        case 'all':
            return $L('全部成员')
        case 'depts':
            return $L('部门')
        case 'projs':
            return $L('项目')
    }
    return (item.startsWith('proj:') ? projectOf(item)?.name : departmentOf(item)?.name) ?? ''
}

/** 全选按钮：keys 为已取回的可选项，complete 为是否已全部取回，count 为可选人数 */
function pillOf(rows: Row[], complete = true, count: number | null = null): View['pill'] {
    if (isSingle.value || !props.showSelectAll) {
        return null
    }
    const keys = rows.map(row => row.key as SelectKey)
    const disabled = keys.filter(isDisabled).length
    const available = (complete || count === null ? keys.length : count) - disabled
    return available > 0 ? {keys, complete, count: available} : null
}

function searchView(): View {
    const local = (rows: Row[]) => rows.filter(row => matchRow(row as {search?: string, name: string}, key.value))
    const sections: Section[] = []
    if (props.users !== null) {
        sections.push({id: 's-users', title: '', items: local(usersRows.value)})
    } else if (props.onlyGroup) {
        sections.push({id: 's-groups', title: '', items: local(recents.value)})
    } else {
        sections.push({id: 's-users', title: isWhole.value ? $L('成员') : '', items: (data.searchResults.get(key.value) ?? []).map(userRow)})
        if (isWhole.value) {
            if (props.showDialog) {
                sections.push({id: 's-groups', title: $L('群组'), items: local(recents.value.filter(row => row.type === 'group'))})
            }
            const sources = [...deptRows.value, ...projRows.value].filter(row => matchRow(row, key.value)).map(row => ({...row, level: 0}))
            sections.push({id: 's-sources', title: $L('部门和项目'), items: sources})
        }
    }
    const visible = sections.filter(section => section.items.length > 0)
    return {title: $L('搜索结果'), meta: $L('(*) 项', visible.reduce((sum, section) => sum + section.items.length, 0)), sections: visible}
}

const view = computed<View>(() => {
    if (searching.value) {
        return searchView()
    }
    const current = viewKey.value
    switch (current) {
        case 'home':
            return {title: localTitle.value, sections: recents.value.length > 0 ? [{id: 'recent', title: recentTitle.value, items: recents.value}] : []}
        case 'recent':
            return {title: recentTitle.value, pill: props.onlyGroup ? pillOf(recents.value) : null, sections: [{id: 'recent', title: '', items: recents.value}]}
        case 'depts':
            return {title: $L('部门'), sections: [{id: 'depts', title: '', items: deptRows.value}]}
        case 'projs':
            return {title: $L('项目'), sections: [{id: 'projs', title: '', items: projRows.value}]}
        case 'users':
            return {title: $L('成员'), meta: $L('(*) 人', usersRows.value.length), pill: pillOf(usersRows.value), sections: [{id: 'users', title: '', items: usersRows.value}]}
    }
    const state = data.members.get(current)
    const rows = state?.list.map(userRow) ?? []
    const count = state?.total ?? (current.startsWith('proj:') ? projectOf(current)?.userid_list.length : current === 'all' ? total.value : departmentOf(current)?.count) ?? 0
    const selected = current === 'all' ? 0 : selectedIn(current)
    return {
        title: current === 'scope' ? $L('成员') : pageTitle(current),
        meta: $L('(*) 人', count) + (selected > 0 ? ` · ${$L('已选(*)', selected)}` : ''),
        pill: pillOf(rows, !state || state.page >= state.last, count),
        sections: current === 'all' ? letterSections(rows) : [{id: current, title: '', items: rows}],
        letters: current === 'all',
    }
})

const listLoading = computed(() => {
    if (searching.value) {
        return data.searchLoading.value && view.value.sections.length === 0
    }
    return !!data.members.get(viewKey.value)?.loading
})
const showEntries = computed(() => narrow.value && isWhole.value && viewKey.value === 'home' && !searching.value)
const isEmpty = computed(() => !listLoading.value && !showEntries.value && view.value.sections.every(section => section.items.length === 0))
const rows = computed(() => view.value.sections.flatMap(section => section.items))
const pillOn = computed(() => !!view.value.pill?.complete && allSelected(selects.value, view.value.pill.keys, rules.value))
const showIndex = computed(() => narrow.value && !!view.value.letters && !searching.value)

// —— 已选 ——
const selectedList = computed(() => [...selects.value].reverse())
const countText = computed(() => props.multipleMax ? `${selects.value.length} / ${props.multipleMax}` : `${selects.value.length}`)
const lastRemovable = computed(() => selectedList.value.find(item => !isLocked(item)))
const canClear = computed(() => lastRemovable.value !== undefined && !isSingle.value)
const canSubmit = computed(() => hasChanges(selects.value, value.value, props.uncancelable))
const stackLimit = computed(() => props.showDialog ? $L('最多可选(*)项', props.multipleMax) : $L('最多可选(*)人', props.multipleMax))

// —— 打开 ——
function memberKeys(item: ViewKey): MemberKeys {
    if (item === 'scope') {
        return {project_id: props.projectId, no_project_id: props.noProjectId, dialog_id: props.dialogId}
    }
    if (item.startsWith('dept:')) {
        return {departments: (departmentOf(item)?.ids ?? [sourceId(item)]).join(',')}
    }
    if (item.startsWith('proj:')) {
        return {project_id: sourceId(item)}
    }
    return {}
}

watch(open, show => {
    if (!show) {
        keyword.value = ''
        popover.value = ''
        return
    }
    native.value = openNativeUserSelect(props, value.value, {
        submit: accept,
        close: () => {
            native.value = false
            open.value = false
        },
    })
    if (native.value) {
        return
    }
    selects.value = [...value.value]
    source.value = 'recent'
    pages.value = ['home']
    pageAnim.value = ''
    kbIndex.value = -1
    chipFocus.value = false
    data.reset()
    recents.value = recentRows(dialogStore.dialogs, {hideAiBot: system.appAiHidden, onlyGroup: props.onlyGroup, showBot: props.showBot, showDialog: props.showDialog})
    if (isWhole.value) {
        void data.loadDepartments()
        void data.loadProjects()
    }
    if (isMemberKey(viewKey.value)) {
        void data.loadMembers(viewKey.value, memberKeys(viewKey.value))
    }
}, {immediate: true})

watch(viewKey, item => {
    kbIndex.value = searching.value ? 0 : -1
    if (open.value && isMemberKey(item)) {
        void data.loadMembers(item, memberKeys(item))
    }
})

watch(keyword, () => {
    kbIndex.value = searching.value ? 0 : -1
    chipFocus.value = false
    if (props.users === null && !props.onlyGroup) {
        data.search(key.value, {...isWhole.value ? {} : memberKeys('scope'), bot: props.showBot ? 2 : 0, disable: props.showDisable ? 2 : 0})
    }
})

watch(kbIndex, () => {
    void nextTick(() => list.value?.querySelector('[data-kb]')?.scrollIntoView({block: 'nearest'}))
})

// 宽屏不自动聚焦搜索框（顶部保持标题栏的样子），焦点放在面板上：方向键、回车照常可用，直接打字会进搜索框
function onOpened() {
    if (!narrow.value) {
        panel.value?.focus({preventScroll: true})
    }
}

function onListScroll(event: Event) {
    const target = event.target as HTMLElement
    if (!searching.value && isMemberKey(viewKey.value) && target.scrollHeight - target.scrollTop - target.clientHeight < 200) {
        void data.loadMembers(viewKey.value, memberKeys(viewKey.value))
    }
}

// —— 导航 ——
function goSource(item: ViewKey) {
    popover.value = ''
    keyword.value = ''
    source.value = item
}

function pushPage(item: ViewKey) {
    keyword.value = ''
    pageAnim.value = 'in'
    pages.value = [...pages.value, item]
}

function popPage() {
    pageAnim.value = 'back'
    pages.value = pages.value.slice(0, -1)
}

// Esc、返回手势：先关浮层，再退回上一级
function beforeClose(): boolean {
    if (popover.value) {
        popover.value = ''
        return false
    }
    if (narrow.value && isWhole.value && pages.value.length > 1) {
        popPage()
        return false
    }
    return true
}

function togglePopover(name: 'source' | 'selected') {
    popover.value = popover.value === name ? '' : name
}

function clearSearch() {
    keyword.value = ''
    input.value?.focus()
}

function scrollToSection(id: string) {
    const title = list.value?.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`)
    // 标题吸顶，滚过后 offsetTop 跟着变，按它下面第一行的位置算
    const row = title?.nextElementSibling as HTMLElement | null
    if (title && row) {
        list.value?.scrollTo({top: row.offsetTop - title.offsetHeight})
    }
}

// —— 选择 ——
function warn(warning?: SelectWarning) {
    if (warning === 'uncancelable') {
        toast.warning($L('不可取消'))
    } else if (warning === 'max') {
        toast.warning($L('已超过最大选择数量'))
    }
}

function onRow(row: Row) {
    if (row.type === 'source') {
        if (narrow.value) {
            pushPage(row.key)
        } else {
            goSource(row.key)
        }
        return
    }
    chipFocus.value = false
    const result = toggleKey(selects.value, row.key, rules.value)
    selects.value = result.selects
    warn(result.warning)
}

async function onPill() {
    const current = viewKey.value
    if (isMemberKey(current)) {
        await data.loadAllMembers(current, memberKeys(current))
        if (current !== viewKey.value || searching.value) {
            return
        }
    }
    const pill = view.value.pill
    if (pill) {
        const result = toggleAll(selects.value, pill.keys, rules.value)
        selects.value = result.selects
        warn(result.warning)
    }
}

function remove(item: SelectKey) {
    if (isLocked(item)) {
        return
    }
    selects.value = selects.value.filter(value => value !== item)
    if (selects.value.length === 0 && popover.value === 'selected') {
        popover.value = ''
    }
}

function clearAll() {
    selects.value = selects.value.filter(isLocked)
    popover.value = ''
}

function onKeydown(event: KeyboardEvent) {
    const typing = event.key === 'Process' || (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey)
    if (input.value && event.target !== input.value && typing) {
        input.value.focus()
        return
    }
    if (event.isComposing || event.key === 'Process') {
        return
    }
    if (event.key === 'ArrowDown') {
        event.preventDefault()
        kbIndex.value = Math.min(rows.value.length - 1, kbIndex.value + 1)
    } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        kbIndex.value = Math.max(0, kbIndex.value - 1)
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        void submit()
    } else if (event.key === 'Enter' && rows.value[kbIndex.value]) {
        event.preventDefault()
        onRow(rows.value[kbIndex.value]!)
    } else if (event.key === 'Backspace' && !keyword.value && !isSingle.value && lastRemovable.value !== undefined) {
        if (chipFocus.value) {
            chipFocus.value = false
            remove(lastRemovable.value)
        } else {
            chipFocus.value = true
        }
    } else {
        chipFocus.value = false
    }
}

/** 确定：beforeSubmit 不通过（返回 false 或失败）时不关、不改值 */
async function accept(keys: SelectKey[]): Promise<boolean> {
    try {
        if (await props.beforeSubmit?.(keys) === false) {
            return false
        }
    } catch {
        return false
    }
    value.value = keys
    emit('submit', keys)
    open.value = false
    return true
}

async function submit() {
    if (submitting.value || !canSubmit.value) {
        return
    }
    submitting.value = true
    try {
        await accept([...selects.value])
    } finally {
        submitting.value = false
    }
}

defineExpose({
    /** 确认后关闭（如转发确认完成后关掉选择器） */
    close: () => {
        open.value = false
    },
})
</script>

<template>
    <DooModal
        :open="open && !native"
        bare
        :width="860"
        :fullscreen="narrow"
        :before-close="beforeClose"
        :class="narrow ? undefined : 'h-[620px]'"
        @update:open="open = $event"
        @opened="onOpened"
    >
        <div
            ref="panel"
            class="@container relative flex min-h-0 min-w-0 flex-1 flex-col text-[14px] leading-normal text-text outline-none"
            tabindex="-1"
            @keydown="onKeydown"
            @click="popover = ''"
        >
            <!-- 宽屏：顶部标题、搜索、关闭 -->
            <div v-if="!narrow" class="flex h-16 shrink-0 items-center gap-3 pr-4 pl-[22px]">
                <span class="max-w-[30%] truncate text-[15px] font-semibold">{{ localTitle }}</span>
                <div class="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3.5 transition-colors duration-250 focus-within:bg-fill">
                    <span class="flex shrink-0 cursor-text text-[17px] text-text-3" @click="input?.focus()">
                        <DooIcon :icon="searching && data.searchLoading.value ? LoaderCircle : Search" :class="searching && data.searchLoading.value && 'animate-spin-slow'" />
                    </span>
                    <input
                        ref="input"
                        v-model="keyword"
                        class="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] text-text outline-0 placeholder:text-text-4"
                        :placeholder="localPlaceholder"
                        autocomplete="off"
                    >
                    <button v-if="keyword" type="button" class="flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-text-4 text-[10px] text-on-accent" :aria-label="$L('清空')" @click="clearSearch">
                        <DooIcon :icon="X" :stroke-width="3" />
                    </button>
                </div>
                <button type="button" class="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[9px] text-[18px] text-text-3 hover:bg-fill-hover hover:text-text" :title="$L('关闭')" @click="open = false">
                    <DooIcon :icon="X" />
                </button>
            </div>

            <!-- 窄屏：标题栏（根页取消，下级页返回上一级）+ 搜索 -->
            <template v-else>
                <div class="relative flex h-[50px] shrink-0 items-center px-2">
                    <button v-if="pages.length > 1 && isWhole" type="button" class="relative z-1 flex h-10 max-w-[40%] cursor-pointer items-center gap-0.5 rounded-[20px] pr-2 text-[16px] text-text active:bg-fill-hover" @click="popPage">
                        <DooIcon :icon="ChevronLeft" class="text-[24px]" />
                        <span class="truncate">{{ pageTitle(pages[pages.length - 2]!) }}</span>
                    </button>
                    <button v-else type="button" class="relative z-1 flex h-10 cursor-pointer items-center rounded-[20px] px-2 text-[16px] text-text-2 active:bg-fill-hover" @click="open = false">{{ $L('取消') }}</button>
                    <span class="pointer-events-none absolute inset-x-[100px] truncate text-center text-[17px] font-semibold">{{ pageTitle(viewKey) }}</span>
                </div>
                <form class="mx-4 mt-0.5 mb-2 flex h-[38px] shrink-0 items-center gap-2 rounded-xl bg-fill px-3 transition-colors duration-250 focus-within:bg-fill-pressed" action="javascript:void(0)" @submit.prevent="hideKeyboard">
                    <span class="flex shrink-0 text-[17px] text-text-3" @click="input?.focus()">
                        <DooIcon :icon="searching && data.searchLoading.value ? LoaderCircle : Search" :class="searching && data.searchLoading.value && 'animate-spin-slow'" />
                    </span>
                    <input
                        ref="input"
                        v-model="keyword"
                        type="search"
                        class="min-w-0 flex-1 border-0 bg-transparent p-0 text-[16px] text-text outline-0 placeholder:text-text-4 [&::-webkit-search-cancel-button]:hidden"
                        :placeholder="localPlaceholder"
                        autocomplete="off"
                    >
                    <button v-if="keyword" type="button" class="flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-text-4 text-[10px] text-on-accent" :aria-label="$L('清空')" @click="clearSearch">
                        <DooIcon :icon="X" :stroke-width="3" />
                    </button>
                </form>
            </template>

            <div class="flex min-h-0 flex-1" :class="narrow ? undefined : 'gap-2 px-3'">
                <!-- 宽屏左栏：来源 -->
                <div
                    v-if="isWhole && !narrow"
                    class="w-[200px] shrink-0 overflow-y-auto rounded-[14px] bg-surface-2 p-1.5 transition-opacity duration-150 [scrollbar-width:none] @max-[660px]:hidden"
                    :class="searching && 'pointer-events-none opacity-35'"
                >
                    <SourceNav :entries="navEntries" :active="source" @go="goSource" />
                </div>

                <div class="relative flex min-w-0 flex-1 flex-col">
                    <!-- 宽屏列表标题（窄时变成来源下拉） -->
                    <div v-if="!narrow" class="flex h-[46px] shrink-0 items-center gap-2 pr-2 pl-3">
                        <button
                            v-if="isWhole && !searching"
                            type="button"
                            class="-ml-2.5 hidden h-[30px] min-w-0 cursor-pointer items-center gap-1 rounded-lg pr-2 pl-2.5 hover:bg-fill-hover @max-[660px]:flex"
                            @click.stop="togglePopover('source')"
                        >
                            <span class="truncate text-[15px] font-semibold">{{ view.title }}</span>
                            <DooIcon :icon="ChevronDown" class="text-[14px] text-text-3" />
                        </button>
                        <span class="truncate text-[15px] font-semibold" :class="isWhole && !searching && '@max-[660px]:hidden'">{{ view.title }}</span>
                        <span v-if="view.meta" class="shrink-0 text-[12px] whitespace-nowrap text-text-3">{{ view.meta }}</span>
                        <button
                            v-if="view.pill"
                            type="button"
                            class="ml-auto flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap transition-colors duration-150 select-none"
                            :class="pillOn ? 'bg-primary-soft text-primary-text' : 'bg-fill text-text-2 hover:bg-fill-pressed hover:text-text'"
                            @click="onPill"
                        >
                            <template v-if="pillOn"><DooIcon :icon="Check" :stroke-width="3" />{{ $L('已全选') }}</template>
                            <template v-else>{{ $L('全选(*)人', view.pill.count) }}</template>
                        </button>
                    </div>
                    <div
                        v-if="popover === 'source'"
                        class="absolute top-[42px] left-0 z-20 max-h-[380px] w-[240px] animate-popper-in overflow-y-auto rounded-[14px] bg-surface-overlay p-1.5 shadow-md @min-[661px]:hidden"
                        @click.stop
                    >
                        <SourceNav :entries="navEntries" :active="source" @go="goSource" />
                    </div>

                    <div
                        ref="list"
                        :key="viewKey"
                        class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
                        :class="[
                            narrow ? 'pb-3' : 'pb-2.5',
                            pageAnim === 'in' && 'animate-page-in',
                            pageAnim === 'back' && 'animate-page-back',
                        ]"
                        @scroll="onListScroll"
                    >
                        <!-- 窄屏首页入口 -->
                        <div v-if="showEntries" class="mx-4 mt-1 mb-1.5 rounded-[14px] bg-surface-2 p-1">
                            <div
                                v-for="entry in entries"
                                :key="entry.key"
                                class="flex h-[50px] cursor-pointer items-center gap-3 rounded-[10px] pr-2.5 pl-3 select-none active:bg-surface"
                                @click="pushPage(entry.key)"
                            >
                                <span class="flex size-[30px] shrink-0 items-center justify-center rounded-[9px] text-[16px] text-on-accent" :style="{background: entry.color}">
                                    <DooIcon :icon="entry.icon" />
                                </span>
                                <span class="flex-1 text-[16px]">{{ entry.name }}</span>
                                <span v-if="entry.badge" class="shrink-0 rounded-full bg-primary-soft px-[7px] text-[12px] leading-[19px] font-semibold text-primary-text tabular-nums">{{ entry.badge }}</span>
                                <span v-else-if="entry.count !== undefined" class="text-[13px] text-text-3">{{ entry.count }}</span>
                                <DooIcon :icon="ChevronRight" class="text-[16px] text-text-4" />
                            </div>
                        </div>
                        <!-- 窄屏成员页标题行：人数 + 全选 -->
                        <div v-if="narrow && view.pill && !searching" class="flex items-center gap-2 py-1.5 pr-4 pl-5">
                            <span class="text-[13px] text-text-3">{{ view.meta }}</span>
                            <button
                                type="button"
                                class="ml-auto flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-[13px] text-[13px] font-medium whitespace-nowrap select-none"
                                :class="pillOn ? 'bg-primary-soft text-primary-text' : 'bg-fill text-text-2 active:bg-fill-pressed'"
                                @click="onPill"
                            >
                                <template v-if="pillOn"><DooIcon :icon="Check" :stroke-width="3" />{{ $L('已全选') }}</template>
                                <template v-else>{{ $L('全选(*)人', view.pill.count) }}</template>
                            </button>
                        </div>

                        <template v-for="section in view.sections" :key="section.id">
                            <div
                                v-if="section.title"
                                class="sticky top-0 z-1 bg-surface font-semibold tracking-[0.3px] text-text-3"
                                :class="narrow ? 'px-5 pt-3.5 pb-1.5 text-[13px]' : 'px-3 pt-2.5 pb-1 text-[11px]'"
                                :data-section="section.id"
                            >
                                {{ section.title }}
                            </div>
                            <SelectRow
                                v-for="row in section.items"
                                :key="`${section.id}-${row.key}`"
                                :row="row"
                                :keyword="key"
                                :mobile="narrow"
                                :indent="row.type === 'source' ? row.level : 0"
                                :selected="row.type !== 'source' && selects.includes(row.key)"
                                :disabled="row.type !== 'source' && isDisabled(row.key)"
                                :locked="row.type !== 'source' && isLocked(row.key)"
                                :single="isSingle"
                                :active="row === rows[kbIndex]"
                                :class="showIndex && 'pr-[26px]'"
                                @click="onRow(row)"
                            />
                        </template>

                        <div v-if="listLoading" class="flex justify-center py-4 text-[18px] text-primary">
                            <DooIcon :icon="LoaderCircle" class="animate-spin-slow" />
                        </div>
                        <div v-else-if="isEmpty" class="flex flex-col items-center gap-2 text-text-3" :class="narrow ? 'pt-[70px] text-[14px]' : 'pt-[90px] text-[13px]'">
                            <DooIcon :icon="Search" class="text-[28px]" />
                            <span v-if="searching">{{ $L('没有找到「(*)」', key) }}</span>
                            <span v-else>{{ $L('暂无结果') }}</span>
                        </div>
                    </div>

                    <!-- 窄屏全部成员：字母索引 -->
                    <div v-if="showIndex" class="absolute top-1/2 right-0.5 z-4 flex -translate-y-1/2 flex-col">
                        <span
                            v-for="section in view.sections"
                            :key="section.id"
                            class="w-[18px] cursor-pointer text-center text-[10px] leading-[15px] font-semibold text-text-3"
                            @click.stop="scrollToSection(section.id)"
                        >{{ section.title }}</span>
                    </div>
                </div>

                <!-- 宽屏右栏：已选 -->
                <div v-if="!narrow" class="flex w-[200px] shrink-0 flex-col rounded-[14px] bg-surface-2 px-1.5 @max-[840px]:hidden">
                    <div class="flex h-[42px] shrink-0 items-baseline gap-1.5 px-2.5 pt-3.5">
                        <span class="text-[12px] font-semibold tracking-[0.3px] text-text-3">{{ $L('已选') }}</span>
                        <span class="text-[12px] text-text-3 tabular-nums">{{ countText }}</span>
                        <button v-if="canClear" type="button" class="ml-auto cursor-pointer text-[12px] text-text-3 hover:text-text" @click.stop="clearAll">{{ $L('清空') }}</button>
                    </div>
                    <div v-if="multipleMax > 1" class="mx-2.5 mb-1.5 h-[3px] shrink-0 overflow-hidden rounded-xs bg-fill">
                        <i
                            class="block h-full rounded-xs transition-[width] duration-250"
                            :class="selects.length >= multipleMax ? 'bg-warning' : 'bg-primary'"
                            :style="{width: `${Math.min(100, selects.length / multipleMax * 100)}%`}"
                        />
                    </div>
                    <div class="min-h-0 flex-1 overflow-y-auto pb-2 [scrollbar-width:none]">
                        <template v-if="selects.length > 0">
                            <SelectedItem
                                v-for="item in selectedList"
                                :key="item"
                                :value="item"
                                variant="side"
                                :locked="isLocked(item)"
                                :focused="chipFocus && item === lastRemovable"
                                @remove="remove(item)"
                            />
                        </template>
                        <div v-else class="flex h-full flex-col items-center justify-center gap-2.5 px-[18px] pb-10 text-center text-[12px] leading-[1.6] text-text-4">
                            <div class="flex pl-2">
                                <span v-for="index in 3" :key="index" class="-ml-2 size-7 rounded-full border-2 border-surface-2 bg-fill" />
                            </div>
                            {{ isSingle ? $L('选择 1 位成员') : $L('勾选的成员会出现在这里') }}
                        </div>
                    </div>
                </div>
            </div>

            <!-- 底部：已选头像串（右栏收起或窄屏时）+ 操作 -->
            <div
                class="relative flex shrink-0 items-center text-[11px] text-text-3"
                :class="narrow
                    ? 'gap-2.5 px-3 py-2.5 before:absolute before:inset-x-0 before:top-0 before:h-px before:origin-top before:scale-y-50 before:bg-separator'
                    : 'h-[68px] gap-4 pr-3.5 pl-[22px] @max-[840px]:pl-3.5'"
            >
                <template v-if="popover === 'selected'">
                    <div v-if="narrow" class="fixed inset-0 z-10 animate-fade-in bg-mask" @click.stop="popover = ''" />
                    <div
                        class="z-20 flex flex-col overflow-hidden bg-surface-overlay"
                        :class="narrow
                            ? 'fixed inset-x-0 bottom-0 max-h-[62%] animate-sheet-in rounded-t-[14px] pt-2 pb-[calc(var(--safe-bottom)+12px)] shadow-md'
                            : 'absolute bottom-[60px] left-3.5 max-h-[340px] w-[260px] animate-popper-in rounded-[14px] p-1.5 shadow-md'"
                        @click.stop
                    >
                        <div class="flex shrink-0 items-center gap-1.5" :class="narrow ? 'px-5 pt-1.5 pb-2' : 'py-1.5 pr-2 pl-2.5'">
                            <span class="font-semibold" :class="narrow ? 'text-[17px] text-text' : 'text-[12px] tracking-[0.3px] text-text-3'">{{ $L('已选') }}</span>
                            <span class="text-text-3 tabular-nums" :class="narrow ? 'text-[14px]' : 'text-[12px]'">{{ countText }}</span>
                            <button v-if="canClear" type="button" class="ml-auto cursor-pointer" :class="narrow ? 'text-[15px] text-text-2' : 'text-[12px] text-text-3 hover:text-text'" @click="clearAll">{{ $L('清空') }}</button>
                        </div>
                        <div class="min-h-0 flex-1 overflow-y-auto">
                            <SelectedItem
                                v-for="item in selectedList"
                                :key="item"
                                :value="item"
                                :variant="narrow ? 'sheet' : 'pop'"
                                :locked="isLocked(item)"
                                @remove="remove(item)"
                            />
                        </div>
                    </div>
                </template>
                <div
                    v-if="selects.length > 0 || multipleMax > 1"
                    class="min-w-0 items-center gap-2.5 select-none"
                    :class="[
                        narrow ? 'flex h-11 flex-1 rounded-[14px] pr-2.5 pl-2 text-[14px]' : 'hidden h-10 rounded-xl pr-3 pl-2 text-[13px] @max-[840px]:flex',
                        selects.length === 0 ? 'cursor-default text-text-4' : ['cursor-pointer text-text-2', narrow ? 'active:bg-fill-hover' : 'hover:bg-fill-hover hover:text-text'],
                    ]"
                    @click.stop="selects.length > 0 && togglePopover('selected')"
                >
                    <template v-if="selects.length > 0">
                        <span class="flex shrink-0 pl-2 *:-ml-2 *:rounded-full *:shadow-[0_0_0_2px_var(--color-surface)]">
                            <template v-for="item in selectedList.slice(0, 4)" :key="item">
                                <DialogAvatar v-if="isGroupKey(item)" :avatar="dialogStore.find(Number(item.slice(2)))?.avatar" :group-type="dialogStore.find(Number(item.slice(2)))?.group_type" :size="narrow ? 28 : 26" />
                                <UserAvatar v-else :userid="item" :size="narrow ? 28 : 26" :dot="false" />
                            </template>
                            <span
                                v-if="selects.length > 4"
                                class="flex items-center justify-center bg-fill font-semibold text-text-2"
                                :class="narrow ? 'size-7 text-[11px]' : 'size-[26px] text-[10px]'"
                            >+{{ selects.length - 4 }}</span>
                        </span>
                        <span class="whitespace-nowrap">{{ $L('已选') }} <b class="text-text tabular-nums">{{ countText }}</b></span>
                        <DooIcon :icon="ChevronUp" class="text-[14px] text-text-3 transition-transform duration-200" :class="popover === 'selected' && 'rotate-180'" />
                    </template>
                    <template v-else>{{ stackLimit }}</template>
                </div>
                <template v-if="!narrow">
                    <span class="flex items-center gap-[5px] whitespace-nowrap @max-[840px]:hidden"><kbd>↑</kbd><kbd>↓</kbd>{{ $L('移动') }}</span>
                    <span class="flex items-center gap-[5px] whitespace-nowrap @max-[840px]:hidden"><kbd>↵</kbd>{{ $L('选择') }}</span>
                    <span v-if="!isSingle" class="flex items-center gap-[5px] whitespace-nowrap @max-[840px]:hidden"><kbd>⌫</kbd>{{ $L('移除最后一位') }}</span>
                    <div class="ml-auto flex gap-2">
                        <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
                        <DooButton type="primary" :loading="submitting" :disabled="!canSubmit" @click="submit">
                            {{ $L('确定') }}
                            <kbd v-if="canSubmit" class="on-accent">{{ modKey }}↵</kbd>
                        </DooButton>
                    </div>
                </template>
                <button
                    v-else
                    type="button"
                    class="ml-auto flex h-11 min-w-[104px] cursor-pointer items-center justify-center gap-2 rounded-[14px] px-5 text-[16px] font-semibold whitespace-nowrap"
                    :class="canSubmit ? 'bg-primary text-on-accent active:opacity-80' : 'cursor-not-allowed bg-fill text-text-4'"
                    @click="submit"
                >
                    <DooIcon v-if="submitting" :icon="LoaderCircle" class="animate-spin-slow text-[14px]" />
                    {{ $L('确定') }}
                </button>
            </div>
        </div>
    </DooModal>
</template>

<style scoped>
kbd {
    border-radius: 5px;
    background: var(--color-fill);
    padding: 2px 6px;
    font-family: inherit;
    font-size: 11px;
    line-height: 14px;
    color: var(--color-text-3);
}

/* 确定按钮里的快捷键提示 */
kbd.on-accent {
    margin-left: 4px;
    background: color-mix(in srgb, var(--color-on-accent) 20%, transparent);
    color: inherit;
}
</style>
