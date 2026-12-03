<script setup lang="ts">
/**
 * 协作文件列表（文件页"协作文件"板块）：会话、项目群聊、任务里发过的文件
 * - 筛选：范围（全部 / 会话 / 项目）及其细分、项目、类型、发送人；关键词来自文件页搜索框，停止输入 400ms 后重新加载；任何筛选变化都从头加载
 * - 加载：游标分页每次 50 条，离底部 180px 时加载下一页；旧请求的结果直接丢弃
 * - 没有搜索词时第一页和筛选条件存 IDB（带版本号和用户 ID），进入时先显示缓存再刷新
 * - 列表 / 宫格两种视图（竖屏时切换按钮在文件页标签栏，横屏在本工具栏）
 * - 点文件：内嵌图片进图片查看器，其他开文件查看页；点来源：任务文件开任务详情，其他定位到会话里的消息
 * - 操作按钮见 CollabActions，下载见 local-files.ts
 * - refresh()：保留当前列表重新拉第一页（文件页的刷新按钮）
 */
import {computed, onMounted, reactive, ref, shallowRef} from 'vue'
import {watchDebounced} from '@vueuse/core'
import {Briefcase, FolderOpen, GitMerge, MessagesSquare} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {openWindow} from '@/app/open'
import {windowState} from '@/app/window-state'
import {previewImage} from '@/dialog/message-file'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {useProjectStore} from '@/project/store'
import {runCommand} from '@/shell/commands'
import {idbGet, idbSaveLater} from '@/storage/idb'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import FileIcon from '../FileIcon.vue'
import {collabViewMode} from '../preferences'
import ViewSwitch from '../ViewSwitch.vue'
import {
    CACHE_VERSION,
    DEFAULT_FILTERS,
    cachedFilters,
    collabIcon,
    collabKey,
    collabName,
    collabSummary,
    collabTime,
    collabTypeText,
    requestParams,
    sourcePath,
    sourceTypeText,
    type CollabCache,
    type CollabFile,
    type CollabFilters,
    type CollabPage,
} from './collaboration'
import CollabActions from './CollabActions.vue'
import {useLocalFiles} from './local-files'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** 协作文件第一页（没有搜索词时） */
        collaborationFileCache: CollabCache
    }
}

const PAGE_SIZE = 50
const SEARCH_DELAY = 400
/** 离底部多近时加载下一页 */
const LOAD_THRESHOLD = 180

const {keyword = ''} = defineProps<{
    keyword?: string
}>()

const user = useUserStore()
const projectStore = useProjectStore()

const filters = reactive<CollabFilters>({...DEFAULT_FILTERS})
const items = shallowRef<CollabFile[]>([])
const cursor = ref<string | number>(0)
const hasMore = ref(false)
const loading = ref(false)
const initializing = ref(true)
const brokenThumbs = reactive(new Set<string>())
const local = useLocalFiles(() => items.value)
let requestId = 0

const searchKey = computed(() => keyword.trim())
const projects = computed(() => projectStore.projects
    .filter(project => !project.deleted_at && !project.archived_at)
    .sort((a, b) => a.name.localeCompare(b.name)))
const summary = computed(() => collabSummary(filters, projects.value.find(project => project.id === filters.projectId)?.name ?? ''))
const summaryIcon = computed(() => ({all: GitMerge, conversation: MessagesSquare, project: Briefcase})[summary.value.icon])

const SCOPES = [
    {value: 'all', label: $L('全部')},
    {value: 'conversation', label: $L('会话')},
    {value: 'project', label: $L('项目')},
] as const
const CONVERSATION_TYPES = [
    {value: 'all', label: $L('全部会话')},
    {value: 'private', label: $L('私聊')},
    {value: 'group', label: $L('群聊')},
] as const
const PROJECT_SOURCES = [
    {value: 'all', label: $L('全部')},
    {value: 'project_chat', label: $L('项目群聊')},
    {value: 'task', label: $L('任务')},
] as const
const FILE_TYPES = [
    {value: 'all', label: $L('所有类型')},
    {value: 'document', label: $L('文档')},
    {value: 'sheet', label: $L('表格')},
    {value: 'slide', label: $L('演示文稿')},
    {value: 'image', label: $L('图片')},
    {value: 'video', label: $L('视频')},
    {value: 'archive', label: $L('压缩包')},
    {value: 'other', label: $L('其他')},
] as const
const SENDERS = [
    {value: 'all', label: $L('所有成员')},
    {value: 'mine', label: $L('我发送的')},
] as const

const SOURCE_COLOR: Record<CollabFile['source_type'], string> = {
    private: 'text-info-text',
    group: 'text-info-text',
    project_chat: 'text-warning-text',
    task: 'text-primary',
}

function setFilter<K extends keyof CollabFilters>(key: K, value: unknown) {
    if (filters[key] === value) {
        return
    }
    filters[key] = value as CollabFilters[K]
    reload()
}

async function load(replace: boolean) {
    if (!replace && (loading.value || !hasMore.value)) {
        return
    }
    const id = ++requestId
    const key = searchKey.value
    loading.value = true
    try {
        const {data} = await get<CollabPage>('file/collaboration/lists', {
            ...requestParams(filters, user.userId),
            key,
            cursor: replace ? 0 : cursor.value,
            take: PAGE_SIZE,
        })
        if (id !== requestId) {
            return
        }
        items.value = replace ? data.list : [...items.value, ...data.list]
        cursor.value = data.next_cursor
        hasMore.value = data.has_more
        void local.refresh(data.list)
        if (replace && !key) {
            idbSaveLater('collaborationFileCache', {version: CACHE_VERSION, userId: user.userId, params: {...filters}, ...data}, 600)
        }
    } catch (error) {
        if (id === requestId) {
            alertApiError(error)
        }
    } finally {
        if (id === requestId) {
            loading.value = false
        }
    }
}

/** 筛选变了：清空后从头加载 */
function reload() {
    items.value = []
    brokenThumbs.clear()
    local.reset()
    void load(true)
}

function refresh() {
    void load(true)
}

function onScroll(event: Event) {
    const target = event.target as HTMLElement
    if (target.scrollHeight - target.scrollTop - target.clientHeight < LOAD_THRESHOLD) {
        void load(false)
    }
}

function thumbnail(item: CollabFile): string {
    return item.image_url && !brokenThumbs.has(collabKey(item)) ? item.image_url : ''
}

function preview(item: CollabFile) {
    if (item.attachment_source === 'inline_image' && item.image_url) {
        previewImage(item.image_url, [])
        return
    }
    openWindow(apiUrl(`../single/file/msg/${item.msg_id}`), {
        name: `file-msg-${item.msg_id}`,
        title: `${item.name} (${formatSize(item.size)})`,
    })
}

function locateMessage(item: CollabFile) {
    runCommand('dialog.locate', {dialogId: item.dialog_id, msgId: item.msg_id})
}

function openSource(item: CollabFile) {
    if (item.source_type === 'task' && item.task_id) {
        runCommand('task.open', item.task_id)
    } else {
        locateMessage(item)
    }
}

onMounted(async () => {
    const cache = await idbGet('collaborationFileCache')
    const cached = cachedFilters(cache, user.userId)
    if (cache && cached) {
        Object.assign(filters, cached)
        if (!searchKey.value) {
            items.value = cache.list
            cursor.value = cache.next_cursor || 0
            hasMore.value = cache.has_more === true
            void local.refresh(cache.list)
        }
    }
    initializing.value = false
    refresh()
})

watchDebounced(searchKey, reload, {debounce: SEARCH_DELAY})

defineExpose({refresh})
</script>

<template>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div class="flex flex-wrap items-center gap-2.5 py-3" :class="windowState.portrait ? 'mx-4' : 'mx-8'">
            <DooRadioGroup :model-value="filters.scope" type="button" size="sm" @update:model-value="setFilter('scope', $event)">
                <DooRadio v-for="item in SCOPES" :key="item.value" :value="item.value">{{ item.label }}</DooRadio>
            </DooRadioGroup>
            <DooRadioGroup
                v-if="filters.scope === 'conversation'"
                :model-value="filters.conversationType"
                type="button"
                size="sm"
                @update:model-value="setFilter('conversationType', $event)"
            >
                <DooRadio v-for="item in CONVERSATION_TYPES" :key="item.value" :value="item.value">{{ item.label }}</DooRadio>
            </DooRadioGroup>
            <DooRadioGroup
                v-if="filters.scope === 'project'"
                :model-value="filters.projectSource"
                type="button"
                size="sm"
                @update:model-value="setFilter('projectSource', $event)"
            >
                <DooRadio v-for="item in PROJECT_SOURCES" :key="item.value" :value="item.value">{{ item.label }}</DooRadio>
            </DooRadioGroup>
            <div class="flex-1" />
            <DooSelect
                v-if="filters.scope === 'project'"
                :model-value="filters.projectId"
                class="w-auto! max-w-45"
                size="small"
                :placeholder="$L('选择项目')"
                @update:model-value="setFilter('projectId', $event)"
            >
                <DooOption :value="0">{{ $L('全部项目') }}</DooOption>
                <DooOption v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</DooOption>
            </DooSelect>
            <DooSelect :model-value="filters.fileType" class="w-auto! max-w-45" size="small" @update:model-value="setFilter('fileType', $event)">
                <DooOption v-for="item in FILE_TYPES" :key="item.value" :value="item.value">{{ item.label }}</DooOption>
            </DooSelect>
            <DooSelect :model-value="filters.senderScope" class="w-auto! max-w-45" size="small" @update:model-value="setFilter('senderScope', $event)">
                <DooOption v-for="item in SENDERS" :key="item.value" :value="item.value">{{ item.label }}</DooOption>
            </DooSelect>
            <ViewSwitch v-if="!windowState.portrait" v-model="collabViewMode" />
        </div>

        <div class="flex min-h-[70px] shrink-0 items-center border-b border-separator" :class="windowState.portrait ? 'mx-4' : 'mx-8'">
            <div class="mr-3 flex size-[38px] shrink-0 items-center justify-center rounded-[7px] bg-primary/10 text-[20px] text-primary">
                <DooIcon :icon="summaryIcon" />
            </div>
            <div class="flex min-w-0 flex-col">
                <strong class="truncate text-[16px] text-text">{{ summary.title }}</strong>
                <span class="mt-1 truncate text-[12px] text-text-3">{{ summary.subtitle }}</span>
            </div>
            <div v-if="items.length > 0" class="ml-auto shrink-0 pl-3 text-[12px] text-text-3">{{ $L('已加载(*)个文件', items.length) }}</div>
        </div>

        <div class="relative min-h-0 flex-1 overflow-auto pb-(--safe-bottom)" @scroll="onScroll">
            <div v-if="initializing || (loading && items.length === 0)" class="flex h-full min-h-65 items-center justify-center"><DooSpin /></div>
            <template v-else-if="items.length > 0">
                <div v-if="collabViewMode === 'table'" class="w-full min-w-272" :class="windowState.portrait ? 'px-4' : 'px-8'">
                    <div class="grid h-11 grid-cols-[minmax(260px,1.7fr)_minmax(210px,1.2fr)_130px_150px_90px_80px] items-center gap-x-4 border-b border-separator px-3 text-[12px] text-text-3">
                        <span>{{ $L('文件名') }}</span>
                        <span>{{ $L('来源') }}</span>
                        <span>{{ $L('发送人') }}</span>
                        <span>{{ $L('时间') }}</span>
                        <span>{{ $L('大小') }}</span>
                        <span class="text-right">{{ $L('操作') }}</span>
                    </div>
                    <div
                        v-for="item in items"
                        :key="collabKey(item)"
                        class="grid min-h-[70px] grid-cols-[minmax(260px,1.7fr)_minmax(210px,1.2fr)_130px_150px_90px_80px] items-center gap-x-4 border-b border-separator px-3 transition-colors hover:bg-primary/3"
                    >
                        <div class="flex min-w-0 cursor-pointer items-center" @click="preview(item)">
                            <div class="mr-3 flex size-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[5px]">
                                <img v-if="thumbnail(item)" :src="thumbnail(item)" alt="" class="size-full rounded-[5px] object-cover" @error="brokenThumbs.add(collabKey(item))">
                                <FileIcon v-else :type="collabIcon(item)" class="size-8" />
                            </div>
                            <div class="flex min-w-0 flex-1 flex-col">
                                <span class="truncate font-medium text-text" :title="collabName(item)">{{ collabName(item) }}</span>
                                <span class="mt-1 text-[11px] text-text-3">{{ collabTypeText(item) }}</span>
                            </div>
                        </div>
                        <div class="flex min-w-0 cursor-pointer flex-col" @click="openSource(item)">
                            <span class="truncate text-[11px] leading-4" :class="SOURCE_COLOR[item.source_type]">{{ sourceTypeText(item) }}</span>
                            <span class="truncate text-[13px] leading-5 text-text" :title="sourcePath(item)">{{ item.source_name }}</span>
                        </div>
                        <div class="flex min-w-0 items-center gap-1.5">
                            <UserAvatar :userid="item.sender.userid" :size="24" />
                            <UserName :userid="item.sender.userid" class="truncate text-text" />
                        </div>
                        <span class="text-[12px] text-text-2">{{ collabTime(item.created_at) }}</span>
                        <span class="text-[12px] text-text-2">{{ formatSize(item.size) }}</span>
                        <CollabActions class="justify-end" :status="local.status(item)" @locate="locateMessage(item)" @download="local.trigger(item)" />
                    </div>
                </div>
                <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3 py-4" :class="windowState.portrait ? 'mx-4' : 'mx-8'">
                    <div
                        v-for="item in items"
                        :key="collabKey(item)"
                        class="group relative min-h-41 min-w-0 cursor-pointer rounded-[7px] border border-border p-3.5 hover:border-primary/55"
                        @click="preview(item)"
                    >
                        <div class="flex size-[42px] items-center justify-center overflow-hidden rounded-[5px]">
                            <img v-if="thumbnail(item)" :src="thumbnail(item)" alt="" class="size-full object-cover" @error="brokenThumbs.add(collabKey(item))">
                            <FileIcon v-else :type="collabIcon(item)" class="size-[38px]" />
                        </div>
                        <div class="mt-3 truncate font-medium text-text" :title="collabName(item)">{{ collabName(item) }}</div>
                        <div class="mt-2 flex min-w-0 flex-col items-start">
                            <span class="text-[11px] leading-4" :class="SOURCE_COLOR[item.source_type]">{{ sourceTypeText(item) }}</span>
                            <span class="max-w-full truncate leading-5 text-text-2" :title="sourcePath(item)">{{ item.source_name }}</span>
                        </div>
                        <div class="mt-2 truncate text-[11px] text-text-3">{{ item.sender.nickname || $L('未知成员') }} · {{ collabTime(item.created_at) }}</div>
                        <CollabActions
                            class="absolute top-2.5 right-2 opacity-0 group-hover:opacity-100 touch:opacity-100"
                            compact
                            :status="local.status(item)"
                            @locate="locateMessage(item)"
                            @download="local.trigger(item)"
                        />
                    </div>
                </div>
                <div v-if="loading" class="flex justify-center py-4"><DooSpin /></div>
                <div v-else-if="!hasMore" class="py-4 text-center text-[12px] text-text-3">{{ $L('没有更多文件了') }}</div>
            </template>
            <div v-else class="flex h-full min-h-65 flex-col items-center justify-center text-text-3">
                <DooIcon :icon="FolderOpen" class="text-[64px]" />
                <p class="mt-3.5">{{ $L('没有找到相关文件') }}</p>
            </div>
        </div>
    </div>
</template>
