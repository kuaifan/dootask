<script setup lang="ts">
/**
 * 开关：v-model 绑定布尔值（或 true-value / false-value，如 1 / 0）
 */
import {SwitchRoot, SwitchThumb} from 'reka-ui'
import type {ChoiceValue} from './choice'

// 类型含 boolean 的 prop 不传时 Vue 会转成 false，这里显式给默认值
const {modelValue = undefined, trueValue = true, falseValue = false} = defineProps<{
    modelValue?: boolean | ChoiceValue
    trueValue?: boolean | ChoiceValue
    falseValue?: boolean | ChoiceValue
    disabled?: boolean
}>()

const emit = defineEmits<{
    'update:modelValue': [value: boolean | ChoiceValue]
}>()
</script>

<template>
    <SwitchRoot
        :model-value="modelValue"
        :true-value="trueValue"
        :false-value="falseValue"
        :disabled="disabled"
        class="relative h-6 w-10 shrink-0 touch:h-[31px] touch:w-[51px] touch:rounded-[16px] cursor-pointer rounded-xl bg-fill-button-pressed align-middle outline-none transition-[background-color,box-shadow] duration-200 focus-visible:shadow-[0_0_0_3px_var(--color-focus-ring-soft)] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary"
        @update:model-value="value => emit('update:modelValue', value as boolean | ChoiceValue)"
    >
        <SwitchThumb class="absolute top-0.5 left-0.5 size-5 touch:size-[27px] rounded-full bg-on-accent shadow-knob transition-transform duration-200 data-[state=checked]:translate-x-4 touch:data-[state=checked]:translate-x-5 motion-reduce:transition-none" />
    </SwitchRoot>
</template>
