<script setup lang="ts">
/**
 * 发送文件前的确认弹窗（加号菜单选的、拖进会话窗口的、粘贴的）；upload 时用作文件页拖入 / 粘贴上传的确认
 * - 标题按内容："发送图片" / "发送文件" / "发送文件/图片"（upload 时为"上传…"，按钮为"立即上传"）
 * - 图片显示预览（最高 500），其他显示文件名和大小；回车直接确认，确认后立即关闭（不会重复确认）
 */
import {computed, onBeforeUnmount, watch} from 'vue'
import {$L} from '@/i18n'
import {formatSize} from '@/utils/size'
import {isImageFile} from '../sending'

const {files, upload = false} = defineProps<{
    files: File[]
    upload?: boolean
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    send: [files: File[]]
}>()

const items = computed(() => files.map(file => ({file, preview: isImageFile(file) ? URL.createObjectURL(file) : ''})))
const title = computed(() => {
    const images = items.value.filter(item => item.preview).length
    if (images === items.value.length) {
        return upload ? $L('上传图片') : $L('发送图片')
    }
    if (images > 0) {
        return upload ? $L('上传文件/图片') : $L('发送文件/图片')
    }
    return upload ? $L('上传文件') : $L('发送文件')
})

function revoke(list: {preview: string}[]) {
    list.forEach(item => item.preview && URL.revokeObjectURL(item.preview))
}

watch(items, (_, old) => revoke(old))
onBeforeUnmount(() => revoke(items.value))

function send() {
    if (!open.value) {
        return
    }
    open.value = false
    emit('send', files)
}
</script>

<template>
    <DooModal v-model:open="open" :title="title" :closable="false" @enter="send">
        <ul class="flex flex-col gap-5" :class="{'items-center': items.every(item => item.preview)}">
            <li v-for="(item, index) in items" :key="index" class="break-all">
                <img v-if="item.preview" :src="item.preview" class="max-h-[500px] max-w-full" alt="">
                <div v-else>{{ $L('文件') }}: {{ item.file.name }} ({{ formatSize(item.file.size) }})</div>
            </li>
        </ul>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" @click="send">{{ upload ? $L('立即上传') : $L('发送') }}</DooButton>
        </template>
    </DooModal>
</template>
