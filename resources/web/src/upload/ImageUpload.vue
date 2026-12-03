<script setup lang="ts">
/**
 * 图片上传：已选图片的缩略图 + 加号块（60×60）
 * - 鼠标设备：悬停缩略图出现"查看 / 删除"；触屏点它弹出同样的选项
 * - 点加号块打开图片空间（ImageBrowser.vue），在里面点选或上传（按 width / height / whcut 裁剪），按完成才换上，关掉不改
 * - 只能选一张（max 1）时，选新的会替换掉原来的
 */
import {computed, ref} from 'vue'
import {Eye, Plus, Trash2} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {openMenu} from '@/ui/menu'
import {useTouch} from '@/ui/viewport'
import {previewImage} from '@/dialog/message-file'
import ImageBrowser from './ImageBrowser.vue'
import {type ImageCrop, type ImageValue, thumbUrl} from './image'

const {max = 1, width, height, whcut} = defineProps<ImageCrop & {
    /** 最多几张 */
    max?: number
}>()

const value = defineModel<ImageValue[]>({default: () => []})

const touch = useTouch()
const browseOpen = ref(false)
const crop = computed<ImageCrop>(() => ({width, height, whcut}))

function view(item: ImageValue) {
    previewImage(item.url, value.value.map(image => ({src: image.url, width: 0, height: 0})))
}

function remove(item: ImageValue) {
    value.value = value.value.filter(image => image !== item)
}

function onImageTap(event: MouseEvent, item: ImageValue) {
    if (!touch.value) {
        return
    }
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('查看'), command: 'view'},
            {label: $L('删除'), command: 'remove', danger: true},
        ],
        onSelect: ({command}) => command === 'view' ? view(item) : remove(item),
    })
}
</script>

<template>
    <div class="flex flex-wrap gap-3">
        <div v-for="item in value" :key="item.path" class="group relative size-15 overflow-hidden rounded-sm bg-surface" @click="onImageTap($event, item)">
            <div class="absolute inset-0 bg-cover bg-center" :style="{backgroundImage: `url(${JSON.stringify(thumbUrl(item.thumb || item.url))})`}" />
            <div class="absolute inset-0 hidden items-center justify-center gap-1.5 bg-media-scrim text-[20px] text-on-accent pointer-fine:group-hover:flex">
                <button type="button" class="cursor-pointer transition-transform pointer-fine:hover:scale-120" :aria-label="$L('查看')" @click="view(item)"><DooIcon :icon="Eye" /></button>
                <button type="button" class="cursor-pointer transition-transform pointer-fine:hover:scale-120" :aria-label="$L('删除')" @click="remove(item)"><DooIcon :icon="Trash2" /></button>
            </div>
        </div>
        <button
            v-if="max === 1 || value.length < max"
            type="button"
            class="flex size-15 cursor-pointer items-center justify-center rounded-sm border border-dashed border-border bg-surface text-[32px] text-text-2 pointer-fine:hover:border-border-hover"
            :aria-label="$L('上传')"
            @click="browseOpen = true"
        >
            <DooIcon :icon="Plus" />
        </button>
        <ImageBrowser v-model:open="browseOpen" v-model="value" :max="max" :crop="crop" />
    </div>
</template>
