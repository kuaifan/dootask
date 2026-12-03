<script setup lang="ts">
/**
 * 只进返回链、不显示任何东西的层：active 时登记到浮层栈（不带遮罩、不挡操作）
 * 它在最上面时 Esc、返回手势、安卓返回键、Cmd+W 触发 back，由使用方决定怎么关（如关掉 AI 浮窗、最前面的微应用），
 * 关掉后把 active 改成 false
 *
 * <DooBack :active="showAssistant" @back="showAssistant = false"/>
 */
import {toRef} from 'vue'
import {useEventListener} from '@vueuse/core'
import {useLayer} from './layer/stack'

const props = defineProps<{
    active: boolean
}>()

const emit = defineEmits<{
    back: []
}>()

const {onEscape} = useLayer(toRef(props, 'active'), {onBack: () => emit('back')})

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        onEscape(event)
    }
})
</script>

<template>
    <slot />
</template>
