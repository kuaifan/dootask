<script setup lang="ts">
/**
 * 滑块：v-model 为数值，拖动时实时更新，松手发 change；方向键、Home / End 调整
 */
import {computed} from 'vue'
import {SliderRange, SliderRoot, SliderThumb, SliderTrack} from 'reka-ui'

const {min = 0, max = 100, step = 1} = defineProps<{
    min?: number
    max?: number
    step?: number
    disabled?: boolean
}>()

const model = defineModel<number>({default: 0})

const emit = defineEmits<{
    change: [value: number]
}>()

const values = computed({
    get: () => [model.value],
    set: list => {
        model.value = list[0] ?? min
    },
})
</script>

<template>
    <SliderRoot
        v-model="values"
        :min="min"
        :max="max"
        :step="step"
        :disabled="disabled"
        class="relative flex h-4 w-full touch:h-11 cursor-pointer touch-none items-center select-none data-disabled:cursor-not-allowed data-disabled:opacity-50"
        @value-commit="list => emit('change', list[0] ?? min)"
    >
        <SliderTrack class="relative h-1 grow rounded-xs bg-fill-button-pressed">
            <SliderRange class="absolute h-full rounded-xs bg-primary" />
        </SliderTrack>
        <SliderThumb class="block size-4 touch:size-6 rounded-full border-2 border-primary bg-surface shadow-sm outline-none transition-transform duration-150 focus-visible:shadow-[0_0_0_3px_var(--color-primary-soft)] active:scale-115 motion-reduce:transition-none" />
    </SliderRoot>
</template>
