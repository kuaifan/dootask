<script setup lang="ts">
/**
 * 单选组：v-model 绑定选中值，里面放 DooRadio（value 为选项值）
 *
 * <DooRadioGroup v-model="mode"><DooRadio value="open">{{$L('开启')}}</DooRadio>...</DooRadioGroup>
 * <DooRadioGroup v-model="type" type="button">（分段按钮，灰底槽里选中项为浮起的白块）
 *
 * type：default 圆点 / button 分段按钮；size：md / sm（只对分段按钮生效）；vertical：竖排；方向键切换选中
 */
import {computed, provide, toRef} from 'vue'
import {RadioGroupRoot} from 'reka-ui'
import {choiceGroupClass, radioGroupKey, type ChoiceValue, type RadioGroupType} from './choice'

const {type = 'default', size = 'md', vertical = false} = defineProps<{
    type?: RadioGroupType
    size?: 'sm' | 'md'
    vertical?: boolean
    disabled?: boolean
}>()

const model = defineModel<ChoiceValue>()

defineSlots<{
    default?(): unknown
}>()

provide(radioGroupKey, {type: toRef(() => type), size: toRef(() => size)})

const groupClass = computed(() => {
    if (type === 'default') {
        return choiceGroupClass(vertical)
    }
    return [
        'inline-flex items-stretch gap-0.5 bg-fill p-0.5 align-middle',
        // 触屏下默认尺寸的分段按钮高 36，比输入框矮一档，避免一排按钮太占地方
        size === 'sm' ? 'h-(--control-height-sm) rounded-(--control-radius-sm)' : 'h-(--control-height-md) rounded-(--control-radius-md) touch:h-9',
    ]
})
</script>

<template>
    <RadioGroupRoot
        :model-value="model"
        :disabled="disabled"
        :orientation="vertical ? 'vertical' : 'horizontal'"
        :class="groupClass"
        @update:model-value="value => model = value as ChoiceValue"
    >
        <slot />
    </RadioGroupRoot>
</template>
