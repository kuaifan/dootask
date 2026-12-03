<script setup lang="ts">
/**
 * 价格页：按语言跳到官网静态页
 */
import {languageName} from '@/i18n'
import {apiUrl} from '@/platform/url'

window.location.href = apiUrl(`../site/${languageName.startsWith('zh') ? 'zh' : 'en'}/price.html`)
</script>

<template>
    <div />
</template>
