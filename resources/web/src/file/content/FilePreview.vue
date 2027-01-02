<script setup lang="ts">
/**
 * 文件只读预览：高度占满父元素
 * - 按分享码（code）或文件 id 调 file/content，可带 historyId 看历史版本；超过 600ms 才显示加载圈
 * - 头部（header 为 false 时不显示；Office 有自己的工具栏，只在移动端有返回按钮时显示）：文件全名、"只读"标记、刷新（加载中显示加载圈）
 * - 后端返回 preview: true 的走在线预览 iframe；其余按类型用对应编辑器的只读模式（见 FileBody，Office 按分享码 / 历史版本取文档）
 */
import {computed, onScopeDispose, ref, watch} from 'vue'
import {RotateCw} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {fileFullName} from '../list'
import type {FileItem} from '../store'
import {fetchContent, isOffice, previewUrl, type FileContentData} from './content'
import FileBody from './FileBody.vue'
import FileFrame from './FileFrame.vue'

const LOADING_DELAY = 600

const {file, code = '', historyId = 0, header = true} = defineProps<{
    file: Pick<FileItem, 'id' | 'name' | 'ext' | 'type'>
    /** 分享码（分享链接打开时用它取内容） */
    code?: string
    historyId?: number
    header?: boolean
}>()

defineSlots<{
    /** 头部最左边（移动端返回按钮） */
    back?(): unknown
}>()

const detail = ref<FileContentData | null>(null)
const loading = ref(0)
const loadingShown = ref(false)
const frameLoaded = ref(false)

const office = computed(() => isOffice(file.type))
const isPreview = computed(() => detail.value?.preview === true)
const frameUrl = computed(() => isPreview.value ? previewUrl(detail.value!) : '')
const spinning = computed(() => loadingShown.value || (isPreview.value && !frameLoaded.value))

let loadingTimer: ReturnType<typeof setTimeout> | undefined
let requestKey = 0

async function load() {
    if (office.value) {
        detail.value = {...file}
        return
    }
    const key = ++requestKey
    loading.value++
    clearTimeout(loadingTimer)
    loadingTimer = setTimeout(() => loadingShown.value = loading.value > 0, LOADING_DELAY)
    try {
        const {content} = await fetchContent(code || file.id, historyId)
        if (key === requestKey) {
            frameLoaded.value = false
            detail.value = content
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
        if (loading.value === 0) {
            clearTimeout(loadingTimer)
            loadingShown.value = false
        }
    }
}

watch(() => [file.id, code, historyId], () => {
    detail.value = null
    void load()
}, {immediate: true})

onScopeDispose(() => clearTimeout(loadingTimer))
</script>

<template>
    <div class="relative flex h-full min-h-0 flex-col">
        <template v-if="detail">
            <header
                v-if="header && (!office || $slots.back)"
                class="flex h-14 shrink-0 items-center gap-3 border-b border-separator px-4"
            >
                <slot name="back" />
                <span class="min-w-0 truncate text-[16px] font-medium text-text select-text">{{ fileFullName(file) }}</span>
                <DooTag class="shrink-0">{{ $L('只读') }}</DooTag>
                <span class="flex size-6 shrink-0 items-center justify-center text-[16px] text-text-2">
                    <DooSpin v-if="loading > 0" />
                    <button v-else type="button" class="flex cursor-pointer hover:text-text" :aria-label="$L('刷新')" @click="load">
                        <DooIcon :icon="RotateCw" />
                    </button>
                </span>
            </header>
            <div class="relative min-h-0 flex-1 select-text">
                <FileFrame v-if="isPreview" :src="frameUrl" @load="frameLoaded = true" />
                <FileBody v-else v-model="detail" :file :code :history-id readonly />
            </div>
        </template>
        <div v-if="spinning" class="absolute inset-0 z-20 flex items-center justify-center"><DooSpin /></div>
    </div>
</template>
