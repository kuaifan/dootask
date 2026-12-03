<script setup lang="ts">
/**
 * 设置子页的表单排版：表单区滚动，底部固定「提交 / 重置」；竖屏时按钮等分一行、大号
 * - #footer 换掉默认按钮，插槽参数 button 是按钮该用的 class / size；hide-footer 不要底栏
 * - drawer：放在抽屉里（管理员的各项设置），排版同项目设置抽屉：底栏按钮靠右、大号，「重置」在前；全屏时两个按钮平分一行
 */
import {computed} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'

const {drawer = false} = defineProps<{
    loading?: boolean
    disabled?: boolean
    /** 默认「提交」 */
    submitText?: string
    hideFooter?: boolean
    drawer?: boolean
}>()

const emit = defineEmits<{
    submit: []
    reset: []
}>()

defineSlots<{
    default?(): unknown
    footer?(props: {button: {class: string, size: 'large' | undefined}}): unknown
}>()

const fullscreen = useMediaQuery('(width < 768px)')

const button = computed(() => ({
    class: windowState.portrait ? 'flex-1' : 'min-w-[94px]',
    size: windowState.portrait ? 'large' as const : undefined,
}))
</script>

<template>
    <div v-if="drawer" class="flex flex-col overflow-hidden!">
        <div class="min-h-0 flex-1 overflow-auto px-[25px] py-5">
            <slot />
        </div>
        <div v-if="!hideFooter" class="flex shrink-0 justify-end gap-4 border-t border-separator px-[25px] py-4" :class="fullscreen ? '*:min-w-0 *:flex-1' : '*:min-w-[100px]'">
            <DooButton size="large" :loading="loading" @click="emit('reset')">{{ $L('重置') }}</DooButton>
            <DooButton type="primary" size="large" :loading="loading" :disabled="disabled" @click="emit('submit')">
                {{ submitText ?? $L('提交') }}
            </DooButton>
        </div>
    </div>
    <div v-else class="flex flex-col overflow-hidden!">
        <div class="min-h-0 flex-1 overflow-auto" :class="windowState.portrait ? 'p-4' : 'px-10 pt-6'">
            <slot />
        </div>
        <div v-if="!hideFooter" class="flex shrink-0 items-center gap-3 border-t border-separator" :class="windowState.portrait ? 'p-4' : 'px-6 pt-4'">
            <slot name="footer" :button="button">
                <DooButton type="primary" :class="button.class" :size="button.size" :loading="loading" :disabled="disabled" @click="emit('submit')">
                    {{ submitText ?? $L('提交') }}
                </DooButton>
                <DooButton :class="button.class" :size="button.size" :loading="loading" @click="emit('reset')">
                    {{ $L('重置') }}
                </DooButton>
            </slot>
        </div>
    </div>
</template>
