<script setup lang="ts">
/**
 * 文件独立页 /single/file/:codeOrFileId（Electron 子窗口、浏览器新标签、分享链接）
 * - 参数是数字时按文件 id，否则按分享码；调 file/one，失败报错，确定后关闭窗口
 * - 标题：看历史版本时用 query history_title，否则"名称 [创建时间]"
 * - 分享码、历史版本（query history_id）、只读权限、竖屏下非"文本"类型用只读预览（App 内不显示预览头部），否则用编辑器
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {get} from '@/api/client'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {isApp} from '@/platform/env'
import {previewOnly} from '../content/content'
import FileContent from '../content/FileContent.vue'
import FilePreview from '../content/FilePreview.vue'
import {useFileStore, type FileItem} from '../store'
import {fileSource, singleFileTitle} from './single'

const route = useRoute()
const store = useFileStore()
const source = computed(() => fileSource(route.params.codeOrFileId))
const historyId = computed(() => routeId(route.query.history_id))

const {data: loaded, spinning} = useSingleLoad(() => route.params.codeOrFileId, async () => {
    const {id, code} = source.value
    const {data} = await get<FileItem>('file/one', {id: code || id})
    if (!code) {
        store.save(data)
    }
    return data
}, {closeOnError: true})

/** 编辑器保存后会更新缓存里的文件（大小等），按文件 id 打开时跟着缓存走 */
const file = computed(() => loaded.value && !source.value.code ? store.find(loaded.value.id) ?? loaded.value : loaded.value)
const preview = computed(() => !!file.value && (!!source.value.code || historyId.value > 0 || previewOnly(file.value, windowState.portrait)))

usePageTitle(() => singleFileTitle(file.value, route.query.history_title))
</script>

<template>
    <main class="relative h-dvh bg-surface">
        <template v-if="file">
            <FilePreview v-if="preview" :file :code="source.code" :history-id :header="!isApp" />
            <FileContent v-else :file />
        </template>
        <div v-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
