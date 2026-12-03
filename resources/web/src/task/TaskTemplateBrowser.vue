<script setup lang="ts">
/**
 * 搜索任务模板（新建任务里点「更多...」）：按关键词搜我能看到的全部模板，滚到底加载下一页；上下键移动、回车选中
 *
 * <TaskTemplateBrowser v-model:open="show" :current-project-id="projectId" @pick="apply" />
 */
import {nextTick, ref, useTemplateRef, watch} from 'vue'
import {LoaderCircle} from 'lucide-vue-next'
import {get} from '@/api/client'
import {$L} from '@/i18n'
import type {TaskTemplate} from '@/project/templates'
import {useTouch} from '@/ui/viewport'

export type BrowsedTemplate = TaskTemplate & {project_name?: string, user_name?: string}

const SEARCH_DELAY = 200
const PAGE_SIZE = 20
/** 离底部多近开始加载下一页 */
const LOAD_MORE_GAP = 40

const {currentProjectId = 0} = defineProps<{
    currentProjectId?: number
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    pick: [template: BrowsedTemplate]
}>()

const touch = useTouch()
const search = useTemplateRef<{focus(): void}>('search')
const listWrap = useTemplateRef<HTMLElement>('listWrap')

const keyword = ref('')
const page = ref(1)
const total = ref(0)
const items = ref<BrowsedTemplate[]>([])
const loading = ref(false)
const selected = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0

watch(open, show => {
    if (show) {
        keyword.value = ''
        reset()
        // 触屏不自动聚焦，免得一打开就弹出软键盘
        if (!touch.value) {
            void nextTick(() => search.value?.focus())
        }
    } else {
        clearTimeout(timer)
    }
})

function reset() {
    page.value = 1
    items.value = []
    selected.value = 0
    void fetch(false)
}

function onKeyword() {
    clearTimeout(timer)
    timer = setTimeout(reset, SEARCH_DELAY)
}

async function fetch(append: boolean) {
    const current = ++seq
    loading.value = true
    try {
        const {data} = await get<{total: number, items: BrowsedTemplate[]}>('project/task/template_search', {
            keyword: keyword.value,
            current_project_id: currentProjectId,
            page: page.value,
            page_size: PAGE_SIZE,
        })
        if (current !== seq) {
            return
        }
        total.value = data.total || 0
        items.value = append ? [...items.value, ...data.items ?? []] : data.items ?? []
    } catch (error) {
        console.warn('[task]', error)
    } finally {
        if (current === seq) {
            loading.value = false
        }
    }
}

function onScroll() {
    const el = listWrap.value
    if (!el || loading.value || items.value.length >= total.value) {
        return
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - LOAD_MORE_GAP) {
        page.value++
        void fetch(true)
    }
}

function moveSelection(delta: number) {
    if (items.value.length > 0) {
        selected.value = Math.max(0, Math.min(items.value.length - 1, selected.value + delta))
        void nextTick(() => listWrap.value?.querySelector('[data-selected]')?.scrollIntoView({block: 'nearest'}))
    }
}

function pick(item: BrowsedTemplate | undefined) {
    if (item) {
        emit('pick', item)
        open.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :width="640" :title="$L('搜索模板')">
        <DooInput
            ref="search"
            v-model="keyword"
            class="mb-2"
            :placeholder="$L('搜索模板')"
            clearable
            @update:model-value="onKeyword"
            @keydown.up.prevent="moveSelection(-1)"
            @keydown.down.prevent="moveSelection(1)"
            @keydown.enter.prevent="pick(items[selected])"
        />
        <div ref="listWrap" class="max-h-[420px] overflow-y-auto pb-3" @scroll="onScroll">
            <div
                v-for="(item, index) in items"
                :key="item.id"
                :data-selected="index === selected || undefined"
                class="cursor-pointer rounded-sm px-3 py-2.5"
                :class="index === selected && 'bg-fill'"
                @click="pick(item)"
                @mouseenter="selected = index"
            >
                <div class="font-medium">{{ item.name }}</div>
                <div class="mt-1 text-[12px] text-text-3">
                    <span>{{ $L('来自(*)', item.project_name || '') }}</span>
                    <span v-if="item.user_name" class="ml-1">· @{{ item.user_name }}</span>
                </div>
            </div>
            <div v-if="loading" class="flex items-center justify-center gap-2 p-5 text-text-3">
                <DooIcon :icon="LoaderCircle" class="animate-spin text-[18px]" />
                {{ $L('加载中') }}
            </div>
            <div v-else-if="items.length === 0" class="p-5 text-center text-text-3">{{ $L('暂无可用模板') }}</div>
        </div>
    </DooModal>
</template>
