<script setup lang="ts">
/**
 * 日期 / 时间 / 颜色选择共用的外壳（只在 DooDatePicker、DooTimePicker、DooColorPicker 里用）：
 * 选择框（前缀图标或 #prefix + 文字 + 清空 / 下拉箭头），或使用方的默认插槽作触发元素；面板（#panel）宽屏在下方弹出、窄屏从底部弹出（标题为 title，默认取 placeholder）
 */
import {computed, ref, useTemplateRef, watch, type Component} from 'vue'
import {PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot} from 'reka-ui'
import {ChevronDown, CircleX} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import DooSheet from './DooSheet.vue'
import type {ButtonSize} from './button'
import {INPUT_SIZES, inputBoxClass, useFieldError} from './input'
import {useLayer} from './layer/stack'
import {COLLISION_PADDING, hostZIndex, splitPlacement, type Placement} from './popper'
import {useNarrow} from './viewport'

const {size = 'default', placement = 'bottom-start', ...props} = defineProps<{
    text: string
    placeholder: string
    icon?: Component
    /** 底部面板的标题，默认取 placeholder */
    title?: string
    /** 框右侧显示下拉箭头 */
    arrow?: boolean
    /** 不显示文字，只留前缀和右侧图标（窄列里的颜色选择等） */
    hideText?: boolean
    clearable?: boolean
    disabled?: boolean
    size?: ButtonSize
    placement?: Placement
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    clear: []
}>()

const slots = defineSlots<{
    default?(): unknown
    prefix?(): unknown
    panel(): unknown
}>()

const narrow = useNarrow()
const anchor = useTemplateRef<HTMLElement>('anchor')
const focused = ref(false)
const error = useFieldError()
const zIndex = ref(0)

const side = computed(() => splitPlacement(placement))
const showClear = computed(() => props.clearable && !!props.text && !props.disabled)

const {zIndex: layerZIndex} = useLayer(computed(() => open.value && !narrow.value), {onBack: close})
watch(open, value => {
    if (value) {
        zIndex.value = Math.max(layerZIndex.value, hostZIndex(anchor.value) + 1)
    }
})

function close() {
    open.value = false
}

function toggle() {
    if (!props.disabled) {
        open.value = !open.value
    }
}

function onKeydown(event: KeyboardEvent) {
    if (['Enter', ' ', 'ArrowDown'].includes(event.key) && !open.value && !props.disabled) {
        event.preventDefault()
        event.stopPropagation()
        open.value = true
    }
}

// 点在触发元素上交给它自己的点击开关，不当作点外面
function onInteractOutside(event: Event) {
    const target = event.target as Node | null
    if (target && anchor.value?.contains(target)) {
        event.preventDefault()
    }
}
</script>

<template>
    <div class="min-w-0 align-middle" :class="slots.default ? 'inline-flex max-w-full' : ['flex w-full', INPUT_SIZES[size]]">
        <PopoverRoot :open="open && !narrow" @update:open="value => value || close()">
            <PopoverAnchor as-child>
                <div v-if="slots.default" ref="anchor" class="inline-flex max-w-full items-center" @click="toggle">
                    <slot />
                </div>
                <div
                    v-else
                    ref="anchor"
                    role="combobox"
                    aria-haspopup="dialog"
                    :aria-expanded="open"
                    :aria-disabled="disabled || undefined"
                    :tabindex="disabled ? undefined : 0"
                    class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 outline-none select-none"
                    :class="inputBoxClass({disabled, focused: focused || open, error})"
                    @click="toggle"
                    @keydown="onKeydown"
                    @focus="focused = true"
                    @blur="focused = false"
                >
                    <slot name="prefix">
                        <DooIcon v-if="icon" :icon="icon" class="shrink-0 text-[16px] text-text-3 touch:text-[18px]" />
                    </slot>
                    <span v-if="!hideText" class="min-w-0 flex-1 truncate tabular-nums" :class="!text && 'text-input-placeholder'">{{ text || placeholder }}</span>
                    <i
                        v-if="showClear"
                        class="flex shrink-0 cursor-pointer text-[16px] text-text-4 transition-colors duration-200 hover:text-text-2 touch:text-[18px]"
                        :class="hideText && 'ml-auto'"
                        @mousedown.prevent
                        @click.stop="emit('clear')"
                    >
                        <DooIcon :icon="CircleX" />
                    </i>
                    <DooIcon
                        v-else-if="arrow"
                        :icon="ChevronDown"
                        class="shrink-0 text-[16px] text-text-3 transition-transform duration-200 motion-reduce:transition-none touch:text-[18px]"
                        :class="[open && 'rotate-180', hideText && 'ml-auto']"
                    />
                </div>
            </PopoverAnchor>
            <PopoverPortal>
                <PopoverContent
                    class="doo-popper overflow-hidden rounded-block bg-surface-overlay shadow-md outline-none"
                    :style="{zIndex}"
                    :side="side.side"
                    :align="side.align"
                    :side-offset="4"
                    :collision-padding="COLLISION_PADDING"
                    hide-when-detached
                    @open-auto-focus.prevent
                    @close-auto-focus.prevent
                    @interact-outside="onInteractOutside"
                >
                    <slot name="panel" />
                </PopoverContent>
            </PopoverPortal>
        </PopoverRoot>
        <DooSheet :open="open && narrow" :title="title || placeholder" @update:open="value => value || close()">
            <slot name="panel" />
        </DooSheet>
    </div>
</template>
