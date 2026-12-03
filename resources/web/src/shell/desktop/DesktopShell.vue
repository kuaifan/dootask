<script setup lang="ts">
/**
 * 桌面主框架：左侧栏 + 右侧页面区，页面切换用 keep-alive 保留状态，页面铺满页面区自己滚动
 * - App 横屏（iPad）也走这里：侧栏和页面各自让出状态栏与底部横条，背景仍铺到屏幕边缘；浏览器、桌面端安全区为 0
 * - 应用的路由页叠在页面区上（MicroAppPages）；窗口打开的应用浮在上面（MicroAppHost 渲染）
 */
import {RouterView} from 'vue-router'
import MicroAppPages from '@/microapp/MicroAppPages.vue'
import Sidebar from './Sidebar.vue'
</script>

<template>
    <div class="flex h-dvh">
        <Sidebar />
        <main class="relative min-w-0 flex-1">
            <RouterView v-slot="{Component}">
                <!-- 会话页是移动端页面，横屏打开时马上换到消息页，不缓存 -->
                <KeepAlive exclude="DialogPage">
                    <component :is="Component" class="absolute inset-0 overflow-auto pt-(--safe-top) pb-(--safe-bottom)" />
                </KeepAlive>
            </RouterView>
            <MicroAppPages />
        </main>
    </div>
</template>
