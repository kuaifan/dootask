<script setup lang="ts">
/**
 * 窄屏标题栏右侧的图标按钮（规格见 nav.ts），如更多菜单的三个点
 *
 * <NavIcon :icon="Ellipsis" :aria-label="$L('更多')" />
 */
import type {Component} from 'vue'
import {NAV_ICON_CLASS} from './nav'

const {icon} = defineProps<{
    icon: Component
}>()
</script>

<template>
    <button type="button" :class="NAV_ICON_CLASS">
        <DooIcon :icon="icon" />
    </button>
</template>
