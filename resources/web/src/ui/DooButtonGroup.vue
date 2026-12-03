<script setup lang="ts">
/**
 * 按钮组：相邻 DooButton 拼成一条（中间直角，按钮之间留 1px 缝透出底色作分隔），size 统一传给组内按钮
 * 按钮外面包了一层（如 DooDropdown 的触发区）时同样拼接
 */
import {provide, toRef} from 'vue'
import {buttonGroupKey, type ButtonSize} from './button'

const props = defineProps<{
    size?: ButtonSize
}>()

provide(buttonGroupKey, {size: toRef(props, 'size')})
</script>

<template>
    <div
        role="group"
        class="inline-flex items-center gap-px align-middle *:not-first:rounded-l-none *:not-last:rounded-r-none [&>:not(:first-child)>button]:rounded-l-none [&>:not(:last-child)>button]:rounded-r-none"
    >
        <slot />
    </div>
</template>
