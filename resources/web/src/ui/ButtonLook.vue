<script setup lang="ts">
/**
 * 给里面的 DooButton 统一弹窗按钮样式（见 button.ts 的 ButtonLook）
 * 只包住弹窗底部那一层：正文里的按钮（如任务动态的「重置」）保持自己的尺寸
 */
import {provide, toRef} from 'vue'
import {buttonLookKey, type ButtonLook} from './button'

const props = defineProps<{
    look: ButtonLook
}>()

provide(buttonLookKey, toRef(props, 'look'))
</script>

<template>
    <slot />
</template>
