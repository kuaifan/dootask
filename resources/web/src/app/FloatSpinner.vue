<script setup lang="ts">
/**
 * 全局加载圈：接口带 spinner 选项时显示（计数见 app/status.ts），盖住页面和浮层，轻提示仍在上面
 */
import {appStatus} from './status'
</script>

<template>
    <Transition
        enter-active-class="transition-opacity duration-200"
        leave-active-class="transition-opacity duration-200"
        enter-from-class="opacity-0"
        leave-to-class="opacity-0"
    >
        <div v-if="appStatus.spinning > 0" class="fixed inset-0 z-999999 flex items-center justify-center bg-[color-mix(in_srgb,var(--color-surface)_60%,transparent)]">
            <DooSpin size="large" />
        </div>
    </Transition>
</template>
