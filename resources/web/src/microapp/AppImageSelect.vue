<script lang="ts">
/**
 * 应用 selectImage 打开的选图窗口（图片空间，第一格可上传）：每个宿主容器（窗口容器、Electron 外部应用宿主页、浏览器桥接页）挂一个
 * - 点选或上传（按应用给的尺寸裁剪）后按完成返回选中的图片
 * - 关掉、没选就按完成都当作取消
 */
import {reactive} from 'vue'
import type {ImageCrop, ImageValue} from '@/upload/image'

const state = reactive({
    open: false,
    value: [] as ImageValue[],
    crop: {width: 0, height: 0, whcut: 'percentage'} as ImageCrop,
})

let settle: ((image: ImageValue | null) => void) | null = null

function finish(image: ImageValue | null) {
    const done = settle
    settle = null
    done?.(image)
}

/** 打开选图窗口，选好时返回图片，取消时为 null；上一次没结束的当作取消 */
export function selectImage(crop: ImageCrop): Promise<ImageValue | null> {
    finish(null)
    state.value = []
    state.crop = crop
    state.open = true
    return new Promise(resolve => {
        settle = resolve
    })
}
</script>

<script setup lang="ts">
import ImageBrowser from '@/upload/ImageBrowser.vue'

function onOpen(open: boolean) {
    // 选好时先发 done 再关；直接关掉的当作取消
    if (!open) {
        setTimeout(() => finish(null))
    }
}
</script>

<template>
    <ImageBrowser
        v-model:open="state.open"
        v-model="state.value"
        :max="1"
        :crop="state.crop"
        @update:open="onOpen"
        @done="finish(state.value[0] ?? null)"
    />
</template>
