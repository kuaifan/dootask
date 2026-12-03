<script setup lang="ts">
/**
 * 复选框组：v-model 绑定选中值数组，里面放 DooCheckbox（value 为选项值）
 * vertical：竖排；方向键在选项间移动焦点
 */
import {CheckboxGroupRoot} from 'reka-ui'
import {choiceGroupClass, type ChoiceValue} from './choice'

const {vertical = false} = defineProps<{
    vertical?: boolean
    disabled?: boolean
}>()

const model = defineModel<ChoiceValue[]>({default: () => []})

defineSlots<{
    default?(): unknown
}>()
</script>

<template>
    <CheckboxGroupRoot v-model="model" :disabled="disabled" :orientation="vertical ? 'vertical' : 'horizontal'" :class="choiceGroupClass(vertical)">
        <slot />
    </CheckboxGroupRoot>
</template>
