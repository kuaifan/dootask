<script setup lang="ts">
/**
 * 数字输入框：v-model 绑定数字，清空时为 null
 * 输入时不改值，失焦或回车时按 min / max / precision 修正后才生效；右侧上下箭头（可按住连续）与键盘 ↑ / ↓ 按 step 增减
 * 触屏设备上改成「− 数字 +」：两侧是与框等高的方形按钮，手指好点
 * append 插槽：贴在框外右侧的单位文字
 *
 * <DooInputNumber v-model="minutes" :min="0"><template #append>{{$L('分钟')}}</template></DooInputNumber>
 */
import {computed, ref, useTemplateRef} from 'vue'
import {NumberFieldDecrement, NumberFieldIncrement, NumberFieldInput, NumberFieldRoot} from 'reka-ui'
import {ChevronDown, ChevronUp, Minus, Plus} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import type {ButtonSize} from './button'
import {INPUT_ADDON, INPUT_SIZES, inputBoxClass, useFieldError} from './input'
import {useTouch} from './viewport'

const {step = 1, size = 'default', ...props} = defineProps<{
    min?: number
    max?: number
    step?: number
    /** 小数位数；不传时保留输入的位数 */
    precision?: number
    size?: ButtonSize
    placeholder?: string
    disabled?: boolean
}>()

const model = defineModel<number | null>({default: null})

defineSlots<{
    prepend?(): unknown
    append?(): unknown
}>()

const root = useTemplateRef<{$el: HTMLElement}>('root')
const focused = ref(false)
const error = useFieldError()
const touch = useTouch()

// 不分组（1000 不显示成 1,000）
const formatOptions = computed<Intl.NumberFormatOptions>(() => ({
    useGrouping: false,
    minimumFractionDigits: props.precision,
    maximumFractionDigits: props.precision ?? 20,
}))

function onUpdate(value: number | undefined) {
    model.value = value === undefined || Number.isNaN(value) ? null : value
}

function focus() {
    root.value?.$el.querySelector('input')?.focus()
}

// 点在框内空白、箭头上也聚焦输入，且不让已聚焦的输入失焦；触屏点 − / + 不聚焦（不弹键盘）
function onBoxMousedown(event: MouseEvent) {
    const target = event.target as HTMLElement
    if (touch.value && target.closest('button')) {
        return
    }
    if (!(target instanceof HTMLInputElement) && !props.disabled) {
        event.preventDefault()
        focus()
    }
}

defineExpose({focus})

// 触屏的 − / + 按钮：与框等高的方块，按下时底色变深；禁用（到上下限或整个禁用）时变淡
const TOUCH_STEP = 'flex aspect-square h-full shrink-0 cursor-pointer items-center justify-center border-separator text-[18px] text-text-2 active:bg-fill disabled:cursor-not-allowed disabled:text-text-4 disabled:active:bg-transparent'
</script>

<template>
    <NumberFieldRoot
        ref="root"
        :model-value="model ?? undefined"
        :min="min"
        :max="max"
        :step="step"
        :step-snapping="false"
        :format-options="formatOptions"
        :disabled="disabled"
        :focus-on-change="!touch"
        disable-wheel-change
        class="group/number inline-flex h-(--input-height) items-stretch align-middle"
        :class="INPUT_SIZES[size]"
        @update:model-value="onUpdate"
    >
        <span v-if="$slots.prepend" :class="[INPUT_ADDON, 'rounded-l-(--input-radius)']">
            <slot name="prepend" />
        </span>
        <div
            class="flex shrink-0 cursor-text items-center"
            :class="[
                inputBoxClass({disabled, focused, error}),
                touch ? 'w-[130px] px-0' : 'w-[100px] pr-0',
                $slots.prepend && 'rounded-l-none',
                $slots.append && 'rounded-r-none',
            ]"
            @mousedown="onBoxMousedown"
        >
            <NumberFieldDecrement v-if="touch" :class="TOUCH_STEP" class="border-r">
                <DooIcon :icon="Minus" />
            </NumberFieldDecrement>
            <NumberFieldInput
                :placeholder="placeholder"
                class="h-full w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit outline-none placeholder:text-input-placeholder disabled:cursor-not-allowed"
                :class="touch && 'text-center'"
                @focus="focused = true"
                @blur="focused = false"
            />
            <NumberFieldIncrement v-if="touch" :class="TOUCH_STEP" class="border-l">
                <DooIcon :icon="Plus" />
            </NumberFieldIncrement>
            <div
                v-else-if="!disabled"
                class="flex w-[22px] shrink-0 flex-col self-stretch border-l border-separator text-[12px] transition-opacity duration-200 group-hover/number:opacity-100"
                :class="focused ? 'opacity-100' : 'opacity-0'"
            >
                <NumberFieldIncrement class="flex flex-1 cursor-pointer items-center justify-center text-text-3 hover:text-primary disabled:cursor-not-allowed disabled:text-text-4">
                    <DooIcon :icon="ChevronUp" />
                </NumberFieldIncrement>
                <NumberFieldDecrement class="flex flex-1 cursor-pointer items-center justify-center border-t border-separator text-text-3 hover:text-primary disabled:cursor-not-allowed disabled:text-text-4">
                    <DooIcon :icon="ChevronDown" />
                </NumberFieldDecrement>
            </div>
        </div>
        <span v-if="$slots.append" :class="[INPUT_ADDON, 'rounded-r-(--input-radius)']">
            <slot name="append" />
        </span>
    </NumberFieldRoot>
</template>
