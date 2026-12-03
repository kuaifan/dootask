<script setup lang="ts">
/**
 * DooSelect 的选项：value 为选项值；label 为选中后框里显示的文字，不传时取选项内容的文字
 * 默认插槽可放自定义内容（如带颜色点、头像的行）
 */
import {computed, inject, onBeforeUnmount, onMounted, onUpdated, reactive, ref, useTemplateRef} from 'vue'
import {Check} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import {nextOptionId, optionGroupKey, selectKey, type SelectOption} from './select'
import type {ChoiceValue} from './choice'

const props = defineProps<{
    value: ChoiceValue
    label?: string
    disabled?: boolean
    /** 红字（如权限里的「删除」） */
    danger?: boolean
}>()

defineSlots<{
    default?(): unknown
}>()

const select = inject(selectKey)!
const group = inject(optionGroupKey, undefined)
const root = useTemplateRef<HTMLElement>('root')
const labelEl = useTemplateRef<HTMLElement>('labelEl')
const slotText = ref('')

const text = computed(() => props.label || slotText.value)
const matched = computed(() => {
    const query = select.query.value.trim().toLowerCase()
    return !query || select.remote.value || text.value.toLowerCase().includes(query)
})

const option: SelectOption = reactive({
    id: nextOptionId(),
    value: computed(() => props.value),
    disabled: computed(() => props.disabled),
    text,
    matched,
    el: root,
}) as unknown as SelectOption

const selected = computed(() => select.isSelected(props.value))
const active = computed(() => select.activeId.value === option.id)

const unregister = [select.register(option), group?.register(option)]
onBeforeUnmount(() => unregister.forEach(fn => fn?.()))

function readText() {
    slotText.value = labelEl.value?.textContent?.trim() ?? ''
}
onMounted(readText)
onUpdated(readText)
</script>

<template>
    <div
        v-show="matched"
        ref="root"
        role="option"
        :aria-selected="selected"
        :aria-disabled="disabled || undefined"
        class="flex cursor-pointer items-center whitespace-nowrap select-none"
        :class="[
            select.narrow.value
                ? 'min-h-12 gap-2.5 rounded-[10px] px-3 text-[16px] [-webkit-tap-highlight-color:transparent]'
                : 'h-[34px] gap-2 rounded-[6px] px-2.5 text-[14px] touch:h-11 touch:text-[16px]',
            disabled ? 'cursor-not-allowed text-text-4' : danger ? 'text-danger-text' : selected ? 'font-medium text-primary-text' : 'text-text',
            !disabled && (select.narrow.value ? 'active:bg-fill' : [active && (danger ? 'bg-danger-soft' : 'bg-fill'), 'touch:active:bg-fill']),
        ]"
        @mousedown.prevent
        @mouseenter="select.hover(option)"
        @click="select.choose(option)"
    >
        <span ref="labelEl" class="min-w-0 flex-1 truncate"><slot>{{ label }}</slot></span>
        <DooIcon v-if="selected" :icon="Check" class="text-primary-text" :class="select.narrow.value ? 'text-[20px]' : 'text-[16px] touch:text-[18px]'" />
    </div>
</template>
