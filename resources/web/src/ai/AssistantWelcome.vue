<script setup lang="ts">
/**
 * AI 助手欢迎页（浮窗对话、还没有消息时）：标题 + 按当前页面场景随机挑的提示卡片，点击把文字填入输入框
 * - 页面切换后 100ms 内只换一次卡片
 */
import {shallowRef} from 'vue'
import {watchDebounced} from '@vueuse/core'
import {Sparkles} from 'lucide-vue-next'
import {$L} from '@/i18n'
import DooIcon from '@/ui/DooIcon.vue'
import {welcomePrompts, type PromptScene, type WelcomePrompt} from './welcome-prompts'

const {scene} = defineProps<{
    scene: PromptScene
}>()

const emit = defineEmits<{
    pick: [text: string]
}>()

const prompts = shallowRef<WelcomePrompt[]>(welcomePrompts(scene))

watchDebounced(() => scene, value => {
    prompts.value = welcomePrompts(value)
}, {debounce: 100})
</script>

<template>
    <!-- 同旧版：图标、标题、提示卡片整体垂直居中，卡片按内容宽度换行居中排列 -->
    <div class="flex min-h-full flex-col items-center justify-center px-2 py-6">
        <div class="mb-6 flex size-13 shrink-0 items-center justify-center rounded-full bg-primary text-[28px] text-on-accent">
            <DooIcon :icon="Sparkles" />
        </div>
        <div class="mb-6 text-base font-medium text-text">{{ $L('欢迎使用 AI 助手') }}</div>
        <div class="flex max-w-full flex-wrap justify-center gap-3 px-2">
            <button
                v-for="prompt in prompts"
                :key="prompt.text"
                type="button"
                class="flex max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-text transition-all hover:border-primary hover:shadow-md active:scale-98"
                @click="emit('pick', prompt.text)"
            >
                <DooIcon :icon="prompt.icon" class="shrink-0 text-[16px] text-primary" />
                <span class="truncate">{{ prompt.text }}</span>
            </button>
        </div>
    </div>
</template>
