<script setup lang="ts">
/**
 * 铺满的应用窗口（独立窗口 /single/apps/:name、App 应用窗口）：整页只有这一个应用，不进浮层栈
 * - 不占返回手势：App 应用窗口的返回由原生决定（host.connectAppWindow），Electron 子窗口关闭前的询问见 host.guardWindowClose
 * - 层级在浮层之下，应用调起的选人、确认框盖在它上面
 */
import type {MicroAppInstance} from './host'
import MicroAppSurface from './MicroAppSurface.vue'

const {app} = defineProps<{
    app: MicroAppInstance
}>()
</script>

<template>
    <div v-if="app.isOpen || app.alive" v-show="app.isOpen" class="fixed inset-0 z-1">
        <MicroAppSurface :app="app" />
    </div>
</template>
