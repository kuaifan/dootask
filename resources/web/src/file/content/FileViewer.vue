<script setup lang="ts">
/**
 * 文件查看 / 编辑（文件页的抽屉、移动端文件页共用）：只读权限或竖屏下非"文本"类型用只读预览，否则用编辑器
 * - confirmDiscard()：关闭前调用，编辑器有未保存修改时确认放弃；返回能不能关
 * - dirty：编辑器有没有未保存的修改
 */
import {computed, useTemplateRef} from 'vue'
import {windowState} from '@/app/window-state'
import type {FileItem} from '../store'
import {previewOnly} from './content'
import FileContent from './FileContent.vue'
import FilePreview from './FilePreview.vue'

const {file} = defineProps<{
    file: FileItem
}>()

defineSlots<{
    back?(): unknown
}>()

const content = useTemplateRef<InstanceType<typeof FileContent>>('content')
const preview = computed(() => previewOnly(file, windowState.portrait))

defineExpose({
    confirmDiscard: (): Promise<boolean> => content.value?.confirmDiscard() ?? Promise.resolve(true),
    dirty: computed(() => content.value?.dirty ?? false),
})
</script>

<template>
    <FilePreview v-if="preview" :file>
        <template v-if="$slots.back" #back><slot name="back" /></template>
    </FilePreview>
    <FileContent v-else ref="content" :file>
        <template v-if="$slots.back" #back><slot name="back" /></template>
    </FileContent>
</template>
