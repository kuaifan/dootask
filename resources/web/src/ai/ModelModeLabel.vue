<script setup lang="ts">
/**
 * 模型胶囊的文字：「模型名 · 权限」，地方不够时截模型名、权限留着；自动灰色，只读蓝、完全允许橙
 */
import {AI_MODE_TONE, aiModeName, type AiMode} from './ai-mode'

defineProps<{
    model: string
    mode?: AiMode
}>()
</script>

<template>
    <span class="truncate">{{ model }}</span>
    <template v-if="mode">
        <span class="size-[3px] shrink-0 rounded-full bg-text-3" />
        <span class="shrink-0" :class="AI_MODE_TONE[mode].text">{{ aiModeName(mode) }}</span>
    </template>
</template>
