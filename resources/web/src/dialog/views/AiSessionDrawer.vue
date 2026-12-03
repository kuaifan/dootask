<script setup lang="ts">
/**
 * AI 机器人会话的历史会话（快捷项 ~ai-session-history）：右侧抽屉，标题"与 xx 会话历史"
 * - dialog/session/list 每页 50 条，滚到末尾续下一页
 * - 每项：当前会话标记、标题（没有时"新会话"）、未读红点、重命名、创建时间；点当前会话直接关闭，点其他的切过去后关闭并重新拉消息
 * - 重命名：输入框不能为空，没改不提交
 */
import {ref, useTemplateRef, watch} from 'vue'
import {useIntersectionObserver} from '@vueuse/core'
import {LoaderCircle, SquarePen} from 'lucide-vue-next'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog as dialogBox} from '@/ui/dialog'
import DooIcon from '@/ui/DooIcon.vue'
import {formatDialogTime} from '../list'

interface AiSession {
    id: number
    title: string
    is_open: number
    unread: number
    created_at: string
    updated_at?: string
}

interface SessionPage {
    data: AiSession[]
    current_page: number
    last_page: number
}

const {dialogId, name} = defineProps<{
    dialogId: number
    /** 会话名 */
    name: string
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    /** 切到了其他会话（分段 ID） */
    switched: [sessionId: number]
}>()

const PAGE_SIZE = 50

const list = ref<AiSession[]>([])
const loading = ref(0)
const page = ref(0)
const hasMore = ref(false)
const openingId = ref(0)
const end = useTemplateRef<HTMLElement>('end')

async function load(next: number) {
    loading.value++
    try {
        const {data} = await get<SessionPage>('dialog/session/list', {dialog_id: dialogId, page: next, pagesize: PAGE_SIZE})
        list.value = data.current_page === 1 ? data.data : [...list.value, ...data.data]
        page.value = data.current_page
        hasMore.value = data.current_page < data.last_page
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

watch(open, value => {
    if (value) {
        list.value = []
        page.value = 0
        hasMore.value = false
        void load(1)
    }
}, {immediate: true})

// 列表末尾进入视野就续下一页。末尾元素按页重建（key 为页码）：每页渲染后观察器重新报一次真实位置，
// 加载完仍在视野里也能接着续，不会拿列表为空时的"可见"误判
useIntersectionObserver(end, ([entry]) => {
    if (entry?.isIntersecting && loading.value === 0 && hasMore.value) {
        void load(page.value + 1)
    }
}, {rootMargin: '0px 0px 10px 0px'})

async function onOpen(item: AiSession) {
    if (item.is_open) {
        open.value = false
        return
    }
    if (openingId.value) {
        return
    }
    openingId.value = item.id
    try {
        await post('dialog/session/open', {session_id: item.id})
        open.value = false
        emit('switched', item.id)
    } catch (error) {
        alertApiError(error)
    } finally {
        openingId.value = 0
    }
}

function onRename(item: AiSession) {
    const placeholder = $L('请输入会话名称')
    void dialogBox.input({
        title: $L('重命名会话'),
        placeholder,
        value: item.title,
        onOk: async value => {
            const title = value.trim()
            if (!title) {
                throw placeholder
            }
            if (title === (item.title || '')) {
                return
            }
            const {data, msg} = await post<{title: string, updated_at?: string}>('dialog/session/rename', {session_id: item.id, title})
            item.title = data.title
            if (data.updated_at !== undefined) {
                item.updated_at = data.updated_at
            }
            return msg
        },
    })
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="500">
        <template #title>{{ $L('与(*)会话历史', name) }}</template>
        <ul class="px-4 py-2">
            <li
                v-for="item in list"
                :key="item.id"
                class="group/session flex h-11 cursor-pointer items-center gap-2 rounded-lg px-3 transition-colors hover:bg-fill"
                @click="onOpen(item)"
            >
                <DooIcon v-if="openingId === item.id" :icon="LoaderCircle" class="shrink-0 animate-spin text-text-3" />
                <span v-if="item.is_open" class="shrink-0 rounded bg-primary-soft px-1.5 text-xs leading-5 text-primary-text">{{ $L('当前') }}</span>
                <span class="min-w-0 flex-1 truncate text-sm text-text" :title="item.title || $L('新会话')">{{ item.title || $L('新会话') }}</span>
                <span v-if="item.unread" class="size-1.5 shrink-0 rounded-full bg-danger" :aria-label="$L('未读')" />
                <button
                    type="button"
                    class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-3 opacity-0 transition hover:bg-fill-hover hover:text-text-2 group-hover/session:opacity-100 pointer-coarse:opacity-100"
                    :aria-label="$L('重命名')"
                    :title="$L('重命名')"
                    @click.stop="onRename(item)"
                >
                    <DooIcon :icon="SquarePen" />
                </button>
                <span class="shrink-0 text-xs text-text-3" :title="item.created_at">{{ formatDialogTime(item.created_at) }}</span>
            </li>
        </ul>
        <div v-if="hasMore || loading > 0" ref="end" :key="page" class="flex h-10 items-center justify-center">
            <DooIcon v-if="loading > 0" :icon="LoaderCircle" class="animate-spin text-text-3" />
        </div>
    </DooDrawer>
</template>
