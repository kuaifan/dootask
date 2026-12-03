<script setup lang="ts">
/**
 * DooSelect 的选项分组：label 为组标题（为空时不显示标题）；本地搜索时组里没有匹配项就整组隐藏
 */
import {computed, inject, provide, shallowReactive} from 'vue'
import {optionGroupKey, selectKey, type SelectOption} from './select'

defineProps<{
    label: string
}>()

defineSlots<{
    default?(): unknown
}>()

const select = inject(selectKey)!
const options = shallowReactive(new Set<SelectOption>())
const hasMatched = computed(() => [...options].some(option => option.matched))

provide(optionGroupKey, {
    register(option) {
        options.add(option)
        return () => options.delete(option)
    },
})
</script>

<template>
    <div v-show="hasMatched" role="group" :aria-label="label" class="not-first:mt-1">
        <div
            v-if="label"
            :class="select.narrow.value
                ? 'px-3 pt-2.5 pb-1 text-[13px] text-text-3'
                : 'px-2.5 pt-1.5 pb-0.5 text-[12px] leading-[18px] text-text-3 touch:pt-2.5 touch:pb-1 touch:text-[13px]'"
        >
            {{ label }}
        </div>
        <slot />
    </div>
</template>
