<script setup lang="ts">
/**
 * 移动端主框架：页面栈 + 底栏（只在 Tab 首页显示），Tab 之间切换沿用同一层
 * 转到后台的应用页出栈时停放在页面栈里（host.isParkedPage），再打开时内容还在
 */
import type {RouteLocationNormalizedLoaded} from 'vue-router'
import {mainTitleBar} from '@/app/title-bar'
import {isParkedPage} from '@/microapp/host'
import {isTabRoute} from '../tabs'
import PageStack from './PageStack.vue'
import {sameRecord} from './page-stack'
import Tabbar from './Tabbar.vue'

function sameLayer(a: RouteLocationNormalizedLoaded, b: RouteLocationNormalizedLoaded): boolean {
    return (isTabRoute(a) && isTabRoute(b)) || sameRecord(a, b)
}
</script>

<template>
    <PageStack :same-layer="sameLayer" :park="isParkedPage">
        <template #layer="{route}">
            <Tabbar v-if="isTabRoute(route)" :route="route" />
        </template>
    </PageStack>
    <!-- Electron 主窗口隐藏系统标题栏时，页面顶上空出的一条拖动窗口（见 app/title-bar.ts） -->
    <div v-if="mainTitleBar" class="titlebar-drag fixed inset-x-0 top-0 h-(--safe-top)" />
</template>
