<script setup lang="ts">
/**
 * 颜色选择：v-model 为 #rrggbb；点开为预设色块，最后一格调系统取色器（拖动时实时生效），下方可直接输入色值（回车或失去焦点生效）
 * 点预设色选中并收起；宽屏在下方弹出、窄屏从底部弹出
 * swatch-only：框里只显示色块和箭头，不显示色值（放在窄列里时用）
 *
 * <DooColorPicker v-model="color" />
 */
import {computed, ref, watch} from 'vue'
import DooInput from './DooInput.vue'
import DooPickerShell from './DooPickerShell.vue'
import type {ButtonSize} from './button'
import {COLOR_PRESETS, HUE_GRADIENT, NATIVE_FALLBACK, normalizeHex} from './color'
import type {Placement} from './popper'
import {useTouch} from './viewport'
import {$L} from '@/i18n'

defineProps<{
    placement?: Placement
    disabled?: boolean
    swatchOnly?: boolean
    size?: ButtonSize
}>()

const model = defineModel<string>({default: ''})
const open = defineModel<boolean>('open', {default: false})

const draft = ref('')
/** 触屏的色块更大，色值输入框跟着用默认高度，前面的色块也放大 */
const touch = useTouch()

const current = computed(() => normalizeHex(model.value))
const isCustom = computed(() => !!current.value && !COLOR_PRESETS.includes(current.value))

watch(open, value => {
    if (value) {
        draft.value = model.value
    }
})

function pick(color: string, close: boolean) {
    draft.value = color
    model.value = color
    if (close) {
        open.value = false
    }
}

function applyDraft() {
    const color = normalizeHex(draft.value)
    if (color) {
        pick(color, false)
    } else {
        draft.value = model.value
    }
}

const SWATCH = 'shrink-0 size-4 rounded-[4px] shadow-[inset_0_0_0_1px_var(--color-border)] touch:size-[18px]'
const CELL = [
    'relative size-6 cursor-pointer rounded-[6px] shadow-[inset_0_0_0_1px_var(--color-swatch-border)] transition-transform duration-150 motion-reduce:transition-none',
    'hover:scale-112 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary touch:size-8',
    'aria-selected:shadow-[0_0_0_2px_var(--color-surface-overlay),0_0_0_4px_var(--color-text)]',
]
</script>

<template>
    <DooPickerShell
        v-model:open="open"
        :text="current"
        :placeholder="$L('请选择')"
        :title="$L('颜色')"
        arrow
        :hide-text="swatchOnly"
        :disabled="disabled"
        :size="size"
        :placement="placement"
    >
        <template #prefix>
            <span :class="SWATCH" class="mr-0.5" :style="{backgroundColor: current || 'transparent'}" />
        </template>
        <template #panel>
            <!-- 按色块网格的宽度收紧并居中，色值输入框与网格同宽（窄屏底部面板比网格宽） -->
            <div class="mx-auto flex w-fit flex-col gap-3 p-3">
                <div class="grid grid-cols-[repeat(8,auto)] gap-2" role="listbox" :aria-label="$L('颜色')">
                    <button
                        v-for="color in COLOR_PRESETS"
                        :key="color"
                        type="button"
                        role="option"
                        :aria-label="color"
                        :aria-selected="current === color"
                        :class="CELL"
                        :style="{backgroundColor: color}"
                        @click="pick(color, true)"
                    />
                    <label
                        v-tooltip="$L('更多颜色')"
                        role="option"
                        :aria-selected="isCustom"
                        :class="CELL"
                        :style="{background: HUE_GRADIENT}"
                    >
                        <input
                            type="color"
                            class="absolute inset-0 size-full cursor-pointer opacity-0"
                            :value="current || NATIVE_FALLBACK"
                            :aria-label="$L('更多颜色')"
                            @input="pick(($event.target as HTMLInputElement).value, false)"
                        >
                    </label>
                </div>
                <DooInput v-model="draft" :size="touch ? 'default' : 'small'" class="w-full" :placeholder="COLOR_PRESETS[0]" @enter="applyDraft" @blur="applyDraft">
                    <template #prefix>
                        <span :class="SWATCH" class="touch:size-5.5!" :style="{backgroundColor: current || 'transparent'}" />
                    </template>
                </DooInput>
            </div>
        </template>
    </DooPickerShell>
</template>
