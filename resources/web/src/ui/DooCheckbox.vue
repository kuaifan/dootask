<script setup lang="ts">
/**
 * 复选框：单独用时 v-model 绑定布尔值（或 true-value / false-value，如 1 / 0）；放在 DooCheckboxGroup 里时 value 为选项值
 *
 * <DooCheckbox v-model="agree">{{$L('同意')}}</DooCheckbox>
 * <DooCheckbox v-model="multiple" :true-value="1" :false-value="0"/>
 * <DooCheckbox :model-value="selected"/>（只显示状态，不接 update 时点击不会改变勾选）
 * <DooCheckboxGroup v-model="list"><DooCheckbox value="a">A</DooCheckbox></DooCheckboxGroup>
 *
 * indeterminate：半选（显示横线），点击后变为勾选
 */
import {CheckboxIndicator, CheckboxRoot} from 'reka-ui'
import {Check, Minus} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import {CHOICE_BOX, CHOICE_LABEL, type ChoiceValue} from './choice'

// 类型含 boolean 的 prop 不传时 Vue 会转成 false，这里显式给默认值
const {modelValue = undefined, trueValue = true, falseValue = false} = defineProps<{
    modelValue?: boolean | ChoiceValue
    value?: ChoiceValue
    trueValue?: boolean | ChoiceValue
    falseValue?: boolean | ChoiceValue
    disabled?: boolean
    indeterminate?: boolean
}>()

const emit = defineEmits<{
    'update:modelValue': [value: boolean | ChoiceValue]
}>()

defineSlots<{
    default?(): unknown
}>()
</script>

<template>
    <label :class="CHOICE_LABEL">
        <CheckboxRoot
            :model-value="indeterminate ? 'indeterminate' : modelValue"
            :value="value"
            :true-value="trueValue"
            :false-value="falseValue"
            :disabled="disabled"
            :class="[CHOICE_BOX, 'rounded-[4px] text-on-accent data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary']"
            @update:model-value="value => emit('update:modelValue', value as boolean | ChoiceValue)"
        >
            <CheckboxIndicator force-mount class="flex text-[12px] touch:text-[14px] transition-[opacity,scale] duration-150 data-[state=unchecked]:scale-60 data-[state=unchecked]:opacity-0 motion-reduce:transition-none">
                <DooIcon :icon="indeterminate ? Minus : Check" :stroke-width="3" />
            </CheckboxIndicator>
        </CheckboxRoot>
        <span v-if="$slots.default" class="min-w-0"><slot /></span>
    </label>
</template>
