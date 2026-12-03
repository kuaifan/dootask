<script setup lang="ts">
/**
 * 网页端的路由页（page）：叠在主框架页面区上，地址是哪个应用就显示哪个，其余隐藏但保留内容（切回来状态还在）
 * 路由组件（MicroAppRoute）在网页端只占位，iframe 渲染在这里，免得 keep-alive 按组件缓存时多个应用共用一个实例
 */
import {computed} from 'vue'
import {keptPages} from './host'
import MicroAppSurface from './MicroAppSurface.vue'

const pages = computed(() => keptPages())
</script>

<template>
    <div v-for="app in pages" v-show="app.isOpen" :key="app.name" class="absolute inset-0 z-1">
        <MicroAppSurface :app="app" />
    </div>
</template>
