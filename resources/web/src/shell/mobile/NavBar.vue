<script setup lang="ts">
/**
 * 移动端导航栏：返回键、居中标题、右侧插槽；顶部含状态栏占位（安全区）。规格以会话页为准（见 nav.ts）
 * - 右侧插槽贴边：图标按钮用 NavIcon；圆角方块按钮（NavBarButton）等自己留出右边距
 * - 返回：传了 @back 由页面自己处理；传了 beforeBack 等它 resolve 再返回（如未保存确认）；否则走返回链
 * - 底色默认 surface，页面底色不同时用 --mobile-header-bg 覆盖（状态栏占位跟着变）
 *
 * <NavBar :title="$L('设置')"><template #right>...</template></NavBar>
 */
import {back} from '../back'
import NavBack from './NavBack.vue'

const props = defineProps<{
    title?: string
    /** 返回前确认：resolve 后返回，reject 留在当前页 */
    beforeBack?: () => Promise<unknown>
    /** 自定义返回（写成 @back） */
    onBack?: () => void
}>()

defineSlots<{
    left?: () => unknown
    right?: () => unknown
}>()

function onBackClick() {
    if (props.onBack) {
        props.onBack()
        return
    }
    if (props.beforeBack) {
        props.beforeBack().then(back, () => {})
        return
    }
    back()
}
</script>

<template>
    <header class="shrink-0 bg-(--mobile-header-bg,var(--color-surface)) pt-(--safe-top)">
        <!-- 两侧等宽保证标题居中；空间不足时两侧保留自身宽度，标题收缩省略 -->
        <div class="grid h-[52px] grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center">
            <div class="flex h-full min-w-[52px] items-center">
                <slot name="left">
                    <NavBack @click="onBackClick" />
                </slot>
            </div>
            <div class="min-w-0 truncate px-2 text-center text-[17px] font-semibold text-text">{{ title }}</div>
            <div class="flex h-full items-center justify-end">
                <slot name="right" />
            </div>
        </div>
    </header>
</template>
