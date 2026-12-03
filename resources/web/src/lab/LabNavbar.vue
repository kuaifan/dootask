<script setup lang="ts">
import {useRouter} from 'vue-router'
import {stackBack} from '@/shell/mobile/navigation'

defineProps<{title: string, back?: boolean}>()
const router = useRouter()
</script>

<template>
    <header class="flex h-12 shrink-0 items-center gap-2 border-b border-separator bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <button v-if="back" class="h-9 rounded-block px-3 text-primary-text active:bg-fill-pressed" @click="stackBack(router, '/lab')">‹ Back</button>
        <h1 class="flex-1 truncate px-2 text-base font-medium text-text">{{ title }}</h1>
        <slot />
    </header>
</template>
