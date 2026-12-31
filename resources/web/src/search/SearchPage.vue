<script setup lang="ts">
/**
 * 手机端搜索页：点结果进入下一页（或浮窗）后返回，关键词、结果、浏览位置都还在（页面栈保留下层页面）；
 * 点关闭或返回离开时页面销毁，下次进入重新开始
 */
import {computed, onMounted, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {goBack} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {pluginProvidersLoaded, refreshPluginSearchProviders, restorePluginSearchProviders} from './plugins'
import SearchPanel from './SearchPanel.vue'

/** App 里有推入动画，动画结束再聚焦，免得键盘弹出打断动画 */
const APP_FOCUS_DELAY = 320

// 层内的 useRoute() 是本层自己的路由，判断是否在栈顶要看全局当前路由
const router = useRouter()
const route = useRoute()
const isTop = () => router.currentRoute.value.name === 'manage-search'
const panel = useTemplateRef<InstanceType<typeof SearchPanel>>('panel')
const contextApp = computed(() => typeof route.query.app === 'string' ? route.query.app : '')

// 冷启动直达时先同步恢复本地缓存的插件搜索源，若本会话尚未拉取过则立即触发拉取（不等待应用列表）
restorePluginSearchProviders()
if (!pluginProvidersLoaded.value) {
    void refreshPluginSearchProviders()
}

usePageTitle(() => $L('搜索'))

onMounted(() => {
    // 带关键词进入（search.open 传了关键词）
    const keyword = route.query.keyword
    if (typeof keyword === 'string' && keyword) {
        panel.value?.setKeyword(keyword)
    }
    setTimeout(() => {
        if (isTop()) {
            panel.value?.focus()
        }
    }, isApp ? APP_FOCUS_DELAY : 0)
})

// iOS 弹出键盘时会把整个网页往上顶；输入框在顶部不会被挡住，顶上去就立即滚回来
watch(() => windowState.scrollY, y => {
    if (y > 0 && isTop()) {
        window.scrollTo(0, 0)
    }
})
</script>

<template>
    <SearchPanel ref="panel" page :context-app="contextApp" @close="goBack" />
</template>
