<script setup lang="ts">
/**
 * 竖屏的网络异常提示条：浮在底栏上方，可关闭；浅底叠在不透明底色上，不透出下面的页面（横屏用弹窗，见 app/exceptions.ts）
 */
import {appStatus} from './status'
</script>

<template>
    <DooAlert
        v-if="appStatus.networkError"
        type="danger"
        show-icon
        closable
        class="absolute inset-x-3 bottom-full mb-3 items-center bg-[linear-gradient(var(--color-danger-soft),var(--color-danger-soft))] bg-surface-raised! shadow-md [&>:first-child]:mt-0"
        @close="appStatus.networkError = ''"
    >
        {{ appStatus.networkError }}
    </DooAlert>
</template>
