<script setup lang="ts">
/**
 * 会话导航栏
 * - 返回键（竖屏会话页）：带其他会话的未读数，点了交给外面（emit back）
 * - 标题区：头像（横屏）、名称（可选中）、群人数和全员 / 部门标签（点开群组设置）、机器人（AI 员工）标签、加载圈；竖屏时标题居中，单聊下面显示在线状态（桌面独立窗口改放到名称 title）
 *   群聊点头像预览大图，单聊点头像、名称打开用户详情；任务已完成的任务群右侧画个淡淡的对勾
 * - 类型标签栏：消息 / 待办（我未完成的数量）/ 标注 / 图片 / 文件 / 链接，有内容才显示；项目 / 任务 / OKR 群多一个"打开项目 / 任务 / OKR"
 *   横屏在标题下面，竖屏是导航栏下的一条；搜索中、键盘高于 120 时隐藏
 * - 更多菜单：搜索消息、独立窗口（Electron 主窗口；会话弹窗里点了顺便关掉弹窗）、在消息中显示（会话弹窗）；单聊查看详情、修改资料、修改提示词、创建群组、举报投诉；群聊群组设置、修改资料、查看头像、举报投诉、退出 / 转让 / 解散
 *   群组设置、修改资料、修改提示词、转让群主、举报投诉交给外面（emit manage）
 * - 会话内搜索：停止输入 600ms 后搜，从最新一条开始定位；上 / 下循环切换；Esc、取消退出
 * - iOS 竖屏页面被系统顶起时（键盘弹出）导航栏跟着下移
 * - 隐藏了系统标题栏的独立窗口：两边让出系统按钮（竖屏标题仍居中），空白处拖动窗口，mac 红绿灯对齐名称那一行；
 *   横屏改为单行（高 52，不显示头像），类型标签放在右侧，放不下时收成当前类型的下拉
 */
import {computed, h, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {createReusableTemplate, useElementSize} from '@vueuse/core'
import {ChevronDown, ChevronUp, CircleCheckBig, Ellipsis, LoaderCircle, Maximize, Minimize, Search, X} from 'lucide-vue-next'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {router} from '@/app/router'
import {titleBarHidden, useWindowTitleBar} from '@/app/title-bar'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {env} from '@/platform/env'
import {hideKeyboard, keyboard} from '@/platform/keyboard'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import NavBack from '@/shell/mobile/NavBack.vue'
import NavIcon from '@/shell/mobile/NavIcon.vue'
import type {DropdownEntry} from '@/ui/dropdown'
import {isInteractiveTarget} from '@/ui/floating-window'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import DooInput from '@/ui/DooInput.vue'
import {useUserBasicStore} from '@/user/basic'
import {onlineText} from '@/user/online'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import DialogAvatar from '../DialogAvatar.vue'
import DialogSwitcher from './DialogSwitcher.vue'
import {confirmDisbandGroup, confirmExitGroup} from '../group'
import {previewImage} from '../message-file'
import type {MessageType} from '../message-rows'
import {closeDialog, openDialogInMessenger, openDialogWindow} from '../open'
import {dialogCompleted, dialogNum, dialogTags, isAiBotDialog, isAiEmployeeDialog} from '../rules'
import {useDialogStore} from '../store'
import type {Dialog} from '../types'

/** 交给外面处理的菜单项（群组与会话管理） */
export type DialogManageAction = 'groupInfo' | 'edit' | 'aiPrompt' | 'transfer' | 'report'

const {dialog, back = false, closable = false, single = false, maximized = false, draggable = false, loading = false, todoCount = 0, divider = true} = defineProps<{
    dialog: Dialog
    back?: boolean
    closable?: boolean
    /** 会话独立窗口（更多菜单顶部显示最近会话切换） */
    single?: boolean
    /** 聊天浮窗是否处于全屏 / 最大化状态 */
    maximized?: boolean
    /** 标题栏空白处可拖动、双击切换最大化（聊天浮窗） */
    draggable?: boolean
    /** 已有消息时又在拉 */
    loading?: boolean
    /** 我在这个会话里未完成的待办数 */
    todoCount?: number
    /** 底线（下面接着待办横条时由它画） */
    divider?: boolean
}>()

const type = defineModel<MessageType>('type', {default: ''})
const searching = defineModel<boolean>('searching', {default: false})

const emit = defineEmits<{
    back: []
    close: []
    /** 切换最大化 / 还原（聊天浮窗） */
    toggleMaximize: []
    /** 标题栏空白处按下开始拖动（聊天浮窗） */
    dragStart: [event: PointerEvent]
    /** 定位到消息（搜索结果） */
    locate: [msgId: number]
    manage: [action: DialogManageAction]
}>()

type TypeTab = MessageType | 'project' | 'task' | 'okr'
interface TypeItem {
    type: TypeTab
    icon: string
    label: string
    count?: number
}

const SEARCH_DELAY = 600
const KEYBOARD_COMPACT = 120

const dialogs = useDialogStore()
const user = useUserStore()
const searchInput = useTemplateRef<InstanceType<typeof DooInput>>('searchInput')

const portrait = computed(() => windowState.portrait)
const tags = computed(() => dialogTags(dialog).filter(({type: tagType}) => tagType !== 'success'))
const completed = computed(() => dialogCompleted(dialog))
const peopleNum = computed(() => dialog.type === 'group' ? dialog.people_user ?? 0 : 0)
const groupLabel = computed(() => ({all: '全员', department: '部门'})[dialog.group_type ?? ''])
const basic = useUserBasicStore()
/** 单聊对方的在线状态（非独立窗口竖屏标题下显示，桌面独立窗口放到名称 title） */
const peerOnline = computed(() => {
    const peer = dialog.type === 'user' ? dialog.dialog_user?.userid ?? 0 : 0
    const info = peer > 0 ? basic.request(peer) : undefined
    return info ? onlineText(info, user.userId) : null
})

/** 其他会话的未读（返回键上） */
const otherUnread = computed(() => {
    const num = dialogs.dialogs.reduce((sum, item) => item.id === dialog.id ? sum : sum + dialogNum(item), 0)
    return num > 999 ? '999+' : num > 0 ? String(num) : ''
})

const compact = computed(() => keyboard.show && keyboard.height > KEYBOARD_COMPACT)

const types = computed(() => {
    const list: TypeItem[] = [{type: '', icon: 'msg', label: $L('消息')}]
    if (dialog.has_todo || todoCount > 0) {
        list.push({type: 'todo', icon: 'todo', label: $L('待办'), count: todoCount})
    }
    const optional = [
        [dialog.has_tag, 'tag', $L('标注')],
        [dialog.has_image, 'image', $L('图片')],
        [dialog.has_file, 'file', $L('文件')],
        [dialog.has_link, 'link', $L('链接')],
    ] as const
    for (const [show, item, label] of optional) {
        if (show) {
            list.push({type: item, icon: item, label})
        }
    }
    const open = ({project: ['project', $L('打开项目')], task: ['task', $L('打开任务')], okr: ['okr', $L('打开OKR')]} as const)[dialog.group_type as 'project' | 'task' | 'okr']
    if (open) {
        list.push({type: open[0], icon: open[0] === 'okr' ? 'task' : open[0], label: open[1]})
    }
    return list
})
const typesShow = computed(() => !compact.value && !searching.value && types.value.length > 1)
/** 单行导航栏：隐藏了系统标题栏的独立窗口横屏时 */
const singleRow = computed(() => titleBarHidden.value && !portrait.value)
/** 横屏支持把类型标签平铺到标题栏右侧的模式（独立窗口 / 聊天浮窗） */
const inlineTypesMode = computed(() => !portrait.value && (singleRow.value || closable))
// 名称那一行的中线：竖屏导航栏高 48 / 52；横屏隐藏了系统标题栏时是单行（高 52）
useWindowTitleBar(() => portrait.value && typesShow.value ? 24 : 26)

const [DefineTypeLabel, TypeLabel] = createReusableTemplate<{item: TypeItem}>()
const [DefineTypes, LandscapeTypes] = createReusableTemplate<{inline: boolean}>()
/** 单行时类型标签和名称（至少留 NAME_MIN_WIDTH）排得下才平铺，否则独立窗口收成下拉、聊天浮窗落到下方独立分类条 */
const NAME_MIN_WIDTH = 160
const headerEl = useTemplateRef<HTMLElement>('header')
const inlineTypesEl = useTemplateRef<HTMLElement>('inlineTypes')
const {width: headerWidth} = useElementSize(headerEl)
const {width: inlineTypesWidth} = useElementSize(inlineTypesEl)
/** 名称右侧另有：标签边距、右侧操作按钮（聊天浮窗含头像 36+10、三按钮 ~100、分类边距 18；独立窗口无头像，单按钮 30 + 左右距 26） */
const typesFit = computed(() => inlineTypesWidth.value > 0 && headerWidth.value - (closable ? NAME_MIN_WIDTH + 172 : NAME_MIN_WIDTH + 56) >= inlineTypesWidth.value)
const currentType = computed(() => types.value.find(item => item.type === type.value) ?? types.value[0]!)
const typeMenu = computed<DropdownEntry[]>(() => types.value.map(item => ({label: item.label, command: item.type, checked: item.type === type.value})))
const typeOf = (command: unknown) => types.value.find(item => item.type === command)!

/** iOS 竖屏：页面被系统顶起时导航栏跟着下移 */
const offset = computed(() => env.platform === 'ios' && portrait.value ? {marginTop: `${Math.max(0, windowState.scrollY)}px`} : undefined)

function selectType(item: TypeTab) {
    const groupId = dialog.group_info?.id ?? 0
    if (item === 'project') {
        if (groupId) {
            if (!portrait.value && router.currentRoute.value.name !== 'manage-messenger') {
                closeDialog()
            }
            goForward({name: 'manage-project', params: {projectId: groupId}})
        }
    } else if (item === 'task') {
        if (groupId) {
            runCommand('task.open', groupId)
        }
    } else if (item === 'okr') {
        if (dialog.link_id) {
            runCommand('okr.open', dialog.link_id)
        }
    } else if (loading) {
        toast.warning($L('正在加载，请稍后再试...'))
    } else {
        type.value = item
    }
}

function viewDetail() {
    if (dialog.type === 'group') {
        if (dialog.avatar) {
            previewImage(dialog.avatar, [])
        }
    } else if (dialog.dialog_user) {
        runCommand('user.open', dialog.dialog_user.userid)
    }
}

// —— 更多菜单 ——
const menu = computed(() => {
    const items: (DropdownEntry | false)[] = [
        {label: $L('搜索消息'), command: 'search'},
        env.isMainWindow && {label: $L('独立窗口'), command: 'window'},
        closable && {label: $L('在消息中显示'), command: 'messenger'},
    ]
    if (dialog.type === 'user') {
        const peer = dialog.dialog_user?.userid ?? 0
        const manageBot = !!dialog.bot && !isAiEmployeeDialog(dialog) && (dialog.bot === user.userId || (peer === dialog.bot && user.isAdmin))
        items.push(
            {label: $L('查看详情'), command: 'detail'},
            manageBot && {label: $L('修改资料'), command: 'edit'},
            isAiBotDialog(dialog) && {label: $L('修改提示词'), command: 'aiPrompt'},
            {label: $L('创建群组'), command: 'create'},
            !dialog.bot && {label: $L('举报投诉'), command: 'report'},
        )
    } else {
        const owner = dialog.owner_id === user.userId
        items.push(
            {label: $L('群组设置'), command: 'groupInfo'},
            (owner || (dialog.group_type === 'all' && user.isAdmin)) && {label: $L('修改资料'), command: 'edit'},
            !!dialog.avatar && {label: $L('查看头像'), command: 'avatar'},
        )
        if (!owner) {
            items.push(
                {label: $L('举报投诉'), command: 'report'},
                {label: $L('退出群组'), command: 'exit', danger: true},
            )
        } else if (dialog.group_type === 'user') {
            items.push(
                {label: $L('转让群主'), command: 'transfer'},
                {label: $L('举报投诉'), command: 'report'},
                {label: $L('解散群组'), command: 'disband', danger: true},
            )
        }
    }
    return items.filter(item => item !== false)
})

function onMoreClick(event: MouseEvent) {
    openMenu({
        target: event.currentTarget as Element,
        placement: 'bottom-end',
        items: menu.value,
        header: () => h(DialogSwitcher, {currentId: dialog.id, single}),
        onSelect: item => onMenu(item.command),
    })
}

function onHeaderPointerDown(event: PointerEvent) {
    if (draggable && !maximized && !searching.value && !isInteractiveTarget(event.target)) {
        emit('dragStart', event)
    }
}

function onHeaderDblClick(event: MouseEvent) {
    if (draggable && !searching.value && !isInteractiveTarget(event.target)) {
        emit('toggleMaximize')
    }
}

function onMenu(command: unknown) {
    switch (command) {
        case 'search':
            void openSearch()
            break
        case 'window':
            openDialogWindow(dialog.id)
            if (router.currentRoute.value.name !== 'manage-messenger') {
                closeDialog()
            }
            break
        case 'messenger':
            openDialogInMessenger(dialog.id)
            break
        case 'detail':
            viewDetail()
            break
        case 'create': {
            const peer = dialog.dialog_user?.userid ?? 0
            runCommand('group.create', peer && peer !== user.userId ? [user.userId, peer] : [user.userId])
            break
        }
        case 'avatar':
            viewDetail()
            break
        case 'exit':
            confirmExitGroup(dialog)
            break
        case 'disband':
            confirmDisbandGroup(dialog)
            break
        case 'groupInfo':
        case 'edit':
        case 'aiPrompt':
        case 'transfer':
        case 'report':
            emit('manage', command)
            break
    }
}

// —— 会话内搜索 ——
const searchKey = ref('')
const searchPending = ref(false)
const results = ref<number[]>([])
const position = ref(0)
let searchTimer: ReturnType<typeof setTimeout> | undefined

async function openSearch() {
    searching.value = true
    await nextTick()
    searchInput.value?.focus()
}

function closeSearch() {
    searching.value = false
    searchKey.value = ''
}

async function search(key: string) {
    try {
        const {data} = await get<{data: number[]}>('search/message', {dialog_id: dialog.id, key, mode: 'position', search_type: 'text'})
        if (searchKey.value !== key) {
            return
        }
        if (data.data.length === 0) {
            toast.warning($L('没有找到相关消息'))
        }
        // 按时间从早到晚排，起始停在最新一条，"上一条"往更早翻
        results.value = [...data.data].sort((a, b) => a - b)
        position.value = results.value.length
    } catch (error) {
        if (searchKey.value === key) {
            toastApiError(error)
        }
    } finally {
        if (searchKey.value === key) {
            searchPending.value = false
        }
    }
}

function switchResult(step: 1 | -1) {
    const total = results.value.length
    if (total === 1) {
        emit('locate', results.value[0]!)
    } else if (total > 1) {
        position.value = (position.value - 1 + step + total) % total + 1
    }
}

watch(searchKey, key => {
    clearTimeout(searchTimer)
    results.value = []
    position.value = 0
    searchPending.value = !!key
    if (key) {
        searchTimer = setTimeout(() => void search(key), SEARCH_DELAY)
    }
})

watch(position, value => {
    const id = results.value[value - 1]
    if (id) {
        emit('locate', id)
    }
})

watch(() => dialog.id, closeSearch)

// 加载转圈延迟显示：刷新、加载更多通常很快，超过 800ms 还没完才转，免得一闪而过；结束立即隐藏
const loadingShow = ref(false)
let loadingTimer: ReturnType<typeof setTimeout> | undefined
watch(() => loading, value => {
    clearTimeout(loadingTimer)
    if (!value) {
        loadingShow.value = false
    } else if (!loadingShow.value) {
        loadingTimer = setTimeout(() => loadingShow.value = true, 800)
    }
}, {immediate: true})

onBeforeUnmount(() => {
    clearTimeout(searchTimer)
    clearTimeout(loadingTimer)
})
</script>

<template>
    <DefineTypeLabel v-slot="{item}">
        <img :src="apiUrl(`../images/dialog/${item.icon}.svg`)" class="mr-1 size-3.5 shrink-0" alt="">
        <span class="truncate">{{ item.label }}</span>
        <em v-if="item.count" class="ml-1 h-4 min-w-4 shrink-0 rounded-full bg-warning px-1 text-center text-[10px] leading-4 font-semibold text-on-accent not-italic">{{ item.count > 99 ? '99+' : item.count }}</em>
    </DefineTypeLabel>
    <DefineTypes v-slot="{inline}">
        <ul class="flex items-center gap-1.5">
            <li v-for="item in types" :key="item.type" class="min-w-0" :class="!inline && 'mt-1'">
                <button
                    type="button"
                    class="flex max-w-full cursor-pointer items-center rounded-[5px] px-1.5 text-[12px] leading-6 whitespace-nowrap"
                    :class="type === item.type ? 'bg-primary-soft font-medium text-primary' : 'text-text'"
                    @click="selectType(item.type)"
                >
                    <TypeLabel :item="item" />
                </button>
            </li>
        </ul>
    </DefineTypes>
    <div class="shrink-0" :style="offset">
        <header
            ref="header"
            class="titlebar-drag relative flex items-center"
            :class="[
                portrait
                    ? [typesShow ? 'h-12' : 'h-[52px]', 'justify-center']
                    : [singleRow ? 'h-[52px]' : closable ? 'h-[56px]' : 'h-[68px]', closable ? 'px-3' : 'pr-[calc(--spacing(5.5)+var(--titlebar-right))] pl-[calc(--spacing(5.5)+var(--titlebar-left))]', {'border-b border-separator': divider && !closable}],
                draggable && !maximized && !searching && 'cursor-move',
            ]"
            @pointerdown="onHeaderPointerDown"
            @dblclick="onHeaderDblClick"
        >
            <NavBack v-if="back" class="absolute! inset-y-0 left-(--titlebar-left)" @click="emit('back')">
                <span v-if="otherUnread" class="absolute top-1/2 left-8 h-6 min-w-6 -translate-y-1/2 rounded-full bg-fill-pressed px-1.5 text-center text-[14px] leading-6 font-medium text-text">{{ otherUnread }}</span>
            </NavBack>

            <div class="flex min-w-0 items-center" :class="portrait ? 'mx-[calc(84px+max(var(--titlebar-left),var(--titlebar-right)))] justify-center' : 'flex-1'">
                <button v-if="!portrait && !singleRow" type="button" class="flex shrink-0 cursor-pointer" :class="closable ? 'mr-2.5' : 'mr-3'" @click="viewDetail">
                    <DialogAvatar v-if="dialog.type === 'group'" :avatar="dialog.avatar" :group-type="dialog.group_type" :size="closable ? 36 : 42" />
                    <UserAvatar v-else-if="dialog.dialog_user" :userid="dialog.dialog_user.userid" :size="closable ? 36 : 42" />
                    <DialogAvatar v-else person :size="closable ? 36 : 42" />
                </button>
                <div class="flex min-w-0 flex-col justify-center" :class="portrait ? 'items-center' : ['relative flex-1', {'pr-[60px]': completed}]">
                    <div class="flex max-w-full items-center gap-1.5" :class="closable ? 'h-5 leading-5' : 'leading-[22px]'">
                        <DooTag v-for="tag in tags" :key="tag.text" :type="tag.type" :size="closable ? 'small' : 'default'">{{ $L(tag.text) }}</DooTag>
                        <h2 data-no-drag :title="env.isSubWindow ? peerOnline?.text : undefined" class="cursor-pointer truncate font-semibold text-text select-text" :class="closable ? 'text-[16px]' : 'text-[17px]'" @click="viewDetail">{{ dialog.name }}</h2>
                        <em v-if="peopleNum > 0" data-no-drag class="shrink-0 cursor-pointer font-medium text-text not-italic" :class="closable ? 'text-[15px]' : 'text-[17px]'" @click="emit('manage', 'groupInfo')">({{ peopleNum }})</em>
                        <DooTag v-if="dialog.bot" :size="closable ? 'small' : 'default'">{{ isAiBotDialog(dialog) ? $L('AI 员工') : $L('机器人') }}</DooTag>
                        <DooTag v-if="groupLabel" data-no-drag :size="closable ? 'small' : 'default'" class="cursor-pointer" @click="emit('manage', 'groupInfo')">{{ $L(groupLabel) }}</DooTag>
                        <DooIcon v-if="loadingShow" :icon="LoaderCircle" class="shrink-0 animate-spin text-[16px] text-text-3" />
                    </div>
                    <div v-if="portrait && !env.isSubWindow && peerOnline" class="scale-90 truncate pt-0.5 text-[12px] leading-4" :class="peerOnline.online ? 'text-primary' : 'text-text-4'">
                        {{ peerOnline.text }}
                    </div>
                    <LandscapeTypes v-if="typesShow && !portrait && !inlineTypesMode" :inline="false" />
                    <DooIcon v-if="completed && !portrait" :icon="CircleCheckBig" class="pointer-events-none absolute top-1/2 right-2 z-2 -translate-y-1/2 text-[40px] text-success-text opacity-20" />
                </div>
            </div>

            <DooIcon v-if="completed && portrait" :icon="CircleCheckBig" class="pointer-events-none absolute top-1/2 right-11 z-2 -translate-y-1/2 text-[36px] text-success-text opacity-20" />

            <template v-if="typesShow && inlineTypesMode">
                <!-- 放不下时仍留着（不可见）量宽度，宽度够了再换回平铺 -->
                <div ref="inlineTypes" class="shrink-0" :class="[closable ? 'mr-1 ml-3.5' : 'mr-2.5 ml-4', !typesFit && 'pointer-events-none invisible absolute right-0']">
                    <LandscapeTypes :inline="true" />
                </div>
                <DooDropdown v-if="singleRow && inlineTypesWidth > 0 && !typesFit" :items="typeMenu" placement="bottom-end" class="mr-2.5 ml-4 shrink-0" @command="command => selectType(command as TypeTab)">
                    <button type="button" class="flex cursor-pointer items-center rounded-[5px] bg-primary-soft px-1.5 text-[12px] leading-6 font-medium whitespace-nowrap text-primary">
                        <TypeLabel :item="currentType" />
                        <DooIcon :icon="ChevronDown" class="ml-0.5 text-[14px]" />
                    </button>
                    <template #item="{item}">
                        <TypeLabel :item="typeOf(item.command)" />
                    </template>
                </DooDropdown>
            </template>

            <div v-if="closable" class="-mr-1.5 flex shrink-0 items-center gap-0.5">
                <button
                    type="button"
                    class="flex size-8 cursor-pointer items-center justify-center rounded-md text-[20px] text-text-2 transition-colors hover:bg-fill"
                    :aria-label="$L('更多')"
                    @click="onMoreClick"
                >
                    <DooIcon :icon="Ellipsis" />
                </button>
                <button
                    v-tooltip="maximized ? $L('退出全屏') : $L('全屏')"
                    type="button"
                    class="flex size-8 cursor-pointer items-center justify-center rounded-md text-[17px] text-text-3 transition-colors hover:bg-fill hover:text-text-2"
                    :aria-label="maximized ? $L('退出全屏') : $L('全屏')"
                    @click="emit('toggleMaximize')"
                >
                    <DooIcon :icon="maximized ? Minimize : Maximize" />
                </button>
                <button
                    type="button"
                    class="group/close flex size-8 cursor-pointer items-center justify-center rounded-md text-[22px] text-text-3 transition-colors hover:bg-fill hover:text-text-2"
                    :aria-label="$L('关闭')"
                    @click="emit('close')"
                >
                    <DooIcon :icon="X" :stroke-width="1.5" class="transition-transform duration-200 group-hover/close:-rotate-90" />
                </button>
            </div>
            <template v-else-if="single">
                <NavIcon v-if="portrait" :icon="Ellipsis" :aria-label="$L('更多')" class="absolute! inset-y-0 right-(--titlebar-right)" @click="onMoreClick" />
                <button
                    v-else
                    type="button"
                    class="-mr-2 flex size-[38px] cursor-pointer items-center justify-center text-[22px] text-text-2"
                    :aria-label="$L('更多')"
                    @click="onMoreClick"
                >
                    <DooIcon :icon="Ellipsis" />
                </button>
            </template>
            <DooDropdown v-else :items="menu" placement="bottom-end" :class="portrait ? 'absolute! inset-y-0 right-(--titlebar-right)' : '-mr-2'" @command="onMenu">
                <NavIcon v-if="portrait" :icon="Ellipsis" :aria-label="$L('更多')" />
                <button
                    v-else
                    type="button"
                    class="flex size-[38px] cursor-pointer items-center justify-center text-[22px] text-text-2"
                    :aria-label="$L('更多')"
                >
                    <DooIcon :icon="Ellipsis" />
                </button>
            </DooDropdown>

            <div v-if="searching" class="absolute inset-x-0 top-0 bottom-px z-3 flex items-center pr-(--titlebar-right) pl-(--titlebar-left)" :class="portrait ? 'bg-bg' : 'bg-canvas'">
                <div class="ml-3.5 flex items-center text-[18px] text-text-2">
                    <button type="button" class="cursor-pointer px-1.5" :aria-label="$L('上一条')" @click="switchResult(-1)"><DooIcon :icon="ChevronUp" /></button>
                    <button type="button" class="cursor-pointer px-1.5" :aria-label="$L('下一条')" @click="switchResult(1)"><DooIcon :icon="ChevronDown" /></button>
                </div>
                <div class="ml-3 flex min-w-0 flex-1 items-center rounded-xl px-1.5" :class="portrait ? 'bg-surface' : 'bg-fill'">
                    <span class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[16px] text-text-3">
                        <DooIcon :icon="searchPending ? LoaderCircle : Search" :class="{'animate-spin': searchPending}" />
                    </span>
                    <DooInput
                        ref="searchInput"
                        v-model="searchKey"
                        type="search"
                        plain
                        clearable
                        class="h-8 min-w-0 flex-1 px-2.5 text-[14px]"
                        :placeholder="$L('搜索消息')"
                        @keydown.esc="closeSearch"
                        @enter="hideKeyboard"
                    />
                    <span v-if="!searchPending && results.length > 0" class="shrink-0 pr-3 text-[14px] text-text-2">{{ position }}/{{ results.length }}</span>
                </div>
                <button type="button" class="cursor-pointer px-4.5 text-[14px] text-primary" @click="closeSearch">{{ $L('取消') }}</button>
            </div>
        </header>

        <div v-if="typesShow && closable && !portrait && !singleRow && inlineTypesWidth > 0 && !typesFit" class="-mt-1 flex h-[30px] shrink-0 items-center px-3 pb-1">
            <div class="w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <LandscapeTypes :inline="true" />
            </div>
        </div>

        <ul v-if="typesShow && portrait" class="flex h-9.5 items-start overflow-x-auto px-2 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <li v-for="item in types" :key="item.type" class="shrink-0">
                <button
                    type="button"
                    class="flex items-center rounded-[5px] px-2 text-[14px] leading-7"
                    :class="type === item.type ? 'bg-primary-soft font-medium text-primary' : 'text-text'"
                    @click="selectType(item.type)"
                >
                    <img :src="apiUrl(`../images/dialog/${item.icon}.svg`)" class="mr-[3px] size-4 shrink-0" alt="">
                    <span>{{ item.label }}</span>
                    <em v-if="item.count" class="ml-1 h-4 min-w-4 rounded-full bg-warning px-1 text-center text-[10px] leading-4 font-semibold text-on-accent not-italic">{{ item.count > 99 ? '99+' : item.count }}</em>
                </button>
            </li>
        </ul>
    </div>
</template>
