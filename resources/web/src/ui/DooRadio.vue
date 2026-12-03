<script setup lang="ts">
/**
 * 单选项，放在 DooRadioGroup 里，value 为选项值；按组的 type 渲染成圆点或分段按钮
 */
import {inject, ref} from 'vue'
import {RadioGroupIndicator, RadioGroupItem} from 'reka-ui'
import {CHOICE_BOX, CHOICE_LABEL, radioGroupKey, type ChoiceValue} from './choice'

defineProps<{
    value: ChoiceValue
    disabled?: boolean
}>()

defineSlots<{
    default?(): unknown
}>()

const group = inject(radioGroupKey, {type: ref('default'), size: ref('md')})
</script>

<template>
    <RadioGroupItem
        v-if="group.type.value === 'button'"
        :value="value"
        :disabled="disabled"
        class="flex cursor-pointer items-center justify-center text-text-2 outline-none transition-[background-color,color,box-shadow] duration-200 select-none enabled:hover:text-text focus-visible:shadow-[0_0_0_2px_var(--color-focus-ring-soft)] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-surface-raised data-[state=checked]:font-medium data-[state=checked]:text-text data-[state=checked]:shadow-sm"
        :class="group.size.value === 'sm'
            ? 'rounded-[calc(var(--control-radius-sm)-2px)] px-2.5 text-(length:--control-font-size-sm)'
            : 'rounded-[calc(var(--control-radius-md)-2px)] px-4 text-[14px] touch:text-[15px]'"
    >
        <slot />
    </RadioGroupItem>
    <label v-else :class="CHOICE_LABEL">
        <RadioGroupItem :value="value" :disabled="disabled" :class="[CHOICE_BOX, 'rounded-full']">
            <RadioGroupIndicator force-mount class="size-1.5 touch:size-2 rounded-full bg-on-accent transition-transform duration-150 data-[state=unchecked]:scale-0 motion-reduce:transition-none" />
        </RadioGroupItem>
        <span v-if="$slots.default" class="min-w-0"><slot /></span>
    </label>
</template>
