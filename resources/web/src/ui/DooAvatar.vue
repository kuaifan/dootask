<script setup lang="ts">
/**
 * 头像：圆形，size 为边长（默认 32）；有 src 显示图片，没有或加载失败显示默认插槽（如名字首字），底色为灰色填充
 * 使用方可用 style 改底色（如按名字取色）；加载失败发 error
 *
 * <DooAvatar :src="user.userimg" :size="40">{{ user.nickname.slice(0, 1) }}</DooAvatar>
 */
import {ref, watch} from 'vue'

const {size = 32, ...props} = defineProps<{
    src?: string
    size?: number
}>()

const emit = defineEmits<{
    error: [event: Event]
}>()

defineSlots<{
    default?(): unknown
}>()

const failed = ref(false)

watch(() => props.src, () => {
    failed.value = false
})

function onError(event: Event) {
    failed.value = true
    emit('error', event)
}
</script>

<template>
    <span
        class="inline-block shrink-0 overflow-hidden rounded-full bg-fill text-center align-middle text-[14px] text-on-accent"
        :style="{width: `${size}px`, height: `${size}px`, lineHeight: `${size}px`}"
    >
        <img
            v-if="src && !failed"
            :src="src"
            alt=""
            class="pointer-events-none block size-full object-cover [-webkit-touch-callout:none]"
            @error="onError"
        >
        <slot v-else />
    </span>
</template>
