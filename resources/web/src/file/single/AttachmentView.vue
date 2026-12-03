<script setup lang="ts">
/**
 * 消息文件、任务文件的只读内容：铺满父元素，按 file_mode 选显示方式
 * - md：Markdown 预览；text：富文本只读；drawio、mind：图表、思维导图只读
 * - code：代码编辑器只读（长文本消息转存的文件按文本消息格式显示）
 * - office：查看模式，文档标识由 loadUpdateAt 取（接口带 only_update_at）
 * - preview：在线预览 iframe（加载完才隐藏加载圈）
 * - 其他显示"不支持单独查看此消息"
 */
import {computed, ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {formatTextMessage} from '@/dialog/text-format'
import '@/dialog/views/content.css'
import {MarkdownPreview, RichEditor} from '@/editor'
import CodeEditor from '@/editor/code/CodeEditor.vue'
import {officeDocumentKey} from '@/editor/office/office'
import OfficeEditor from '@/editor/office/OfficeEditor.vue'
import {$L} from '@/i18n'
import {useUserStore} from '@/user/store'
import {previewUrl, type FileContentData} from '../content/content'
import DrawioEditor from '../content/DrawioEditor.vue'
import FileFrame from '../content/FileFrame.vue'
import MindEditor from '../content/MindEditor.vue'
import {isLongTextName, type AttachmentDetail} from './single'

const {detail, name, ext, officeUrl, loadUpdateAt} = defineProps<{
    detail: AttachmentDetail
    /** 完整文件名 */
    name: string
    ext: string
    /** Office 文档下载地址（接口路径） */
    officeUrl: string
    loadUpdateAt: () => Promise<{id: number, update_at: string}>
}>()

const user = useUserStore()
const content = ref<FileContentData>({})
const documentKey = ref('')
const frameLoaded = ref(false)

const text = computed(() => content.value.content ?? '')
const frameUrl = computed(() => detail.file_mode === 'preview' ? previewUrl(content.value) : '')
const longText = computed(() => detail.file_mode === 'code' && isLongTextName(name))

watch(() => detail, async value => {
    content.value = {...value.content}
    frameLoaded.value = false
    documentKey.value = ''
    if (value.file_mode === 'office') {
        try {
            documentKey.value = officeDocumentKey(await loadUpdateAt())
        } catch (error) {
            alertApiError(error)
        }
    }
}, {immediate: true})
</script>

<template>
    <div class="relative size-full">
        <MarkdownPreview v-if="detail.file_mode === 'md'" class="size-full overflow-auto px-8 py-4" :content="text" />
        <RichEditor v-else-if="detail.file_mode === 'text'" :model-value="text" readonly />
        <DrawioEditor v-else-if="detail.file_mode === 'drawio'" v-model="content" :title="name" readonly />
        <MindEditor v-else-if="detail.file_mode === 'mind'" v-model="content" readonly />
        <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的文本消息 -->
        <div v-else-if="longText" class="message-text size-full overflow-auto p-4 whitespace-pre-wrap select-text" v-html="formatTextMessage(text, user.userId)" />
        <CodeEditor v-else-if="detail.file_mode === 'code'" :model-value="text" :name :ext readonly />
        <template v-else-if="detail.file_mode === 'office'">
            <OfficeEditor v-if="documentKey" :type="ext" :name :ext :url="officeUrl" :document-key />
        </template>
        <template v-else-if="detail.file_mode === 'preview'">
            <FileFrame :src="frameUrl" @load="frameLoaded = true" />
            <div v-if="!frameLoaded" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
        </template>
        <div v-else class="flex size-full items-center justify-center text-text-3">{{ $L('不支持单独查看此消息') }}</div>
    </div>
</template>
