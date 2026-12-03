<script setup lang="ts">
/**
 * 全局搜索面板（输入框、类型栏、结果列表）：桌面端由 SearchModal 放在弹窗里，手机端由 SearchPage 承载（page）
 * - 类型栏只列出有结果的类型，放不下时横向滑动，两端渐隐
 * - 「全部」下每类显示 10 条（手机 3 条），超出或可能还有更多时分类标题右侧「查看全部」
 * - 触屏设备有结果时打开不聚焦（免得键盘挡住结果），force 时总是聚焦；拖动结果时收起 App 键盘
 * - AI 可用时结果上方是 AI 搜索（SearchAnswer）：搜索框按 Tab 搜当前输入；回答显示时不显示空状态；App 隐藏 AI 时去掉 AI 机器人单聊结果
 * - 关键词交给 AI 助手页面上下文（searchViewing，弹窗、搜索页各一份）
 *
 * 事件：close 点关闭；leave 打开的结果会离开当前界面（跳页面，或在消息页内打开会话），任务、会话浮窗叠在上面打开不触发；AI 回答里的链接同样规则
 */
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {useEventListener, useResizeObserver} from '@vueuse/core'
import {useRoute} from 'vue-router'
import {CircleX, Search, X} from 'lucide-vue-next'
import SearchAnswer from '@/ai/SearchAnswer.vue'
import type {DootaskLinkType} from '@/app/dootask-link'
import {goForward} from '@/app/navigation'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import FileIcon from '@/file/FileIcon.vue'
import {shakeFile} from '@/file/shake'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {hideKeyboard, setKeyboardAvoid} from '@/platform/keyboard'
import {runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import DooInput from '@/ui/DooInput.vue'
import EmptyIcon from '@/ui/EmptyIcon.vue'
import {dialog} from '@/ui/dialog'
import {useTouch} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import {formatActivity, SEARCH_TYPES, type SearchItem, type SearchTag, type SearchType} from './sources'
import {useSearch} from './use-search'
import {searchViewing} from './viewing'

const {page = false} = defineProps<{
    page?: boolean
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

const {keyword, action, searching, items, groups, tagTypes, reset: resetSearch} = useSearch(computed(() => page ? 3 : 10), computed(() => system.appAiHidden))

const viewingKey = page ? 'pageKeyword' : 'modalKeyword'
watch(() => keyword.value.trim(), value => (searchViewing[viewingKey] = value), {immediate: true})
onBeforeUnmount(() => (searchViewing[viewingKey] = ''))

const aiAvailable = computed(() => microApps.assistantVisible)
const aiShowing = ref(false)

/** 没有结果时的空状态：AI 回答显示时不显示；AI 可用时没输入由 AI 搜索的说明顶替 */
const showEmpty = computed(() => {
    if (items.value.length > 0 || aiShowing.value) {
        return false
    }
    return !aiAvailable.value || searching.value || !!keyword.value.trim()
})

const placeholder = computed(() => {
    if (!aiAvailable.value) {
        return $L('请输入关键字')
    }
    return page ? $L('搜索，或让 AI 帮你找') : $L('搜索关键字，或用一句话描述让 AI 帮你找')
})

const showTags = computed(() => [{type: '' as const, name: '全部'}, ...SEARCH_TYPES.filter(({type}) => tagTypes.value.includes(type))])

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

function leaveIfInMessenger() {
    if (route.name === 'manage-messenger') {
        emit('leave')
    }
}

function open(item: SearchItem) {
    switch (item.type) {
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
    }
}

/** Tab：AI 搜索当前输入 */
function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Tab' || event.shiftKey || !aiAvailable.value || !keyword.value.trim()) {
        return
    }
    event.preventDefault()
    aiAnswer.value?.trigger()
    setScrollTop(0)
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
    /** 填入关键词开始搜索 */
    setKeyword(value: string) {
        keyword.value = value
        setScrollTop(0)
    },
    /** 清空关键词与结果 */
    reset() {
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
                v-if="tagTypes.length > 0"
                ref="tags"
                class="flex overflow-x-auto overflow-y-hidden scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                :class="page ? '-mx-3 gap-2 px-3 pt-3' : 'gap-2.5 border-t border-separator px-5 pt-3.5'"
                :style="fadeMask && {maskImage: fadeMask}"
                @scroll="updateFade"
            >
                <button
                    v-for="tag in showTags"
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
                    {{ $L(tag.name) }}
                </button>
            </div>
        </div>

        <div class="flex min-h-0 flex-auto flex-col" :class="!page && tagTypes.length === 0 && 'border-t border-separator'">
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
                    :class="aiAvailable ? 'px-6 pt-8 pb-10' : 'h-67 px-6 pt-3.5 pb-12'"
                >
                    <EmptyIcon class="py-1 text-[44px]" />
                    <template v-if="searching">
                        <span class="text-[15px] font-medium">{{ $L('正在拼命搜索...') }}</span>
                        <span class="max-w-full truncate opacity-80">{{ $L('正在查找跟「(*)」相关的结果', shortKey) }}</span>
                    </template>
                    <span v-else-if="!keyword.trim()" class="max-w-75 break-all opacity-80">{{ $L('请输入关键字搜索') }}</span>
                    <template v-else>
                        <span class="text-[15px] font-medium">{{ $L('暂无相关结果') }}</span>
                        <span class="max-w-full truncate opacity-80">{{ $L('未搜到跟「(*)」相关的结果', shortKey) }}</span>
                    </template>
                </div>
                <ul v-for="group in groups" :key="group.type" class="p-2.5" :class="page && 'first:mt-1'">
                    <li v-if="!action" class="sticky -top-px z-9 flex items-center justify-between bg-surface px-3 py-2">
                        <span>{{ $L(group.name) }}</span>
                        <button v-if="group.more" type="button" class="cursor-pointer text-[12px] text-primary" @click="selectTag(group.type)">{{ $L('查看全部') }}</button>
                    </li>
                    <li
                        v-for="item in group.items"
                        :key="item.uid"
                        class="flex cursor-pointer items-start rounded-lg p-3 transition-colors duration-150 hover:bg-fill-hover touch:active:bg-fill"
                        @click="open(item)"
                    >
                        <span class="m-0.5 flex size-9.5 shrink-0">
                            <FileIcon v-if="item.icon.kind === 'file'" :type="item.icon.fileType" :share="item.icon.share" class="size-full" />
                            <UserAvatar v-else-if="item.icon.kind === 'user'" :userid="item.icon.userid" :size="38" />
                            <DialogAvatar v-else-if="item.icon.kind === 'dialog'" :avatar="item.icon.avatar" :group-type="item.icon.groupType" :person="item.icon.person" :size="38" />
                            <DialogAvatar v-else :group-type="item.icon.kind" :size="38" />
                        </span>
                        <div class="ml-3 min-w-0 flex-1">
                            <div class="flex items-center justify-between">
                                <span class="min-w-0 flex-1 truncate font-medium">{{ item.title }}</span>
                                <span v-if="item.activity" class="shrink-0 pl-6 text-text-3/70" :title="item.activity">{{ formatActivity(item.activity) }}</span>
                            </div>
                            <div class="line-clamp-2 pt-0.5 break-all">
                                <span
                                    v-for="(tag, index) in item.tags"
                                    :key="index"
                                    class="mr-1.5 rounded-sm px-1 py-0.5 text-[12px] break-keep text-on-accent"
                                    :class="TAG_TONES[tag.tone]"
                                >{{ tag.name }}</span>
                                <span class="text-[13px] text-text-3/70">{{ item.desc }}</span>
                            </div>
                        </div>
                    </li>
                </ul>
            </div>
        </div>
    </div>
</template>
