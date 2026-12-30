<script setup lang="ts">
/**
 * 全局搜索入口（命令 search.open，可带关键词；快捷键 Ctrl/⌘ + F、/）
 * - 横屏：弹窗；关闭只是隐藏，再打开时关键词、结果、浏览位置都保留
 * - 竖屏：进入搜索页 manage-search；弹窗开着时转成竖屏就关掉
 * - 是否开着交给 AI 助手页面上下文（searchViewing）
 */
import {onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {goForward} from '@/app/navigation'
import {windowState} from '@/app/window-state'
import {currentMicroAppId} from '@/microapp/host'
import {lockAppScroll} from '@/platform/app'
import {registerCommand} from '@/shell/commands'
import SearchPanel from './SearchPanel.vue'
import {searchViewing} from './viewing'

const route = useRoute()
const panel = useTemplateRef<InstanceType<typeof SearchPanel>>('panel')
const open = ref(false)
let scrollTop = 0
let pendingAppId = ''
let pendingForceApp = false
let pendingKeyword = ''

function show(keyword?: string) {
    const appId = currentMicroAppId(route)
    if (windowState.portrait) {
        if (route.name !== 'manage-search') {
            const query: Record<string, string> = {}
            if (keyword) {
                query.keyword = keyword
            }
            if (appId) {
                query.app = appId
            }
            goForward({name: 'manage-search', query: Object.keys(query).length ? query : undefined})
        }
        return
    }
    if (panel.value) {
        panel.value.syncContextApp(appId, !!keyword)
        if (keyword) {
            panel.value.setKeyword(keyword)
        }
    } else {
        pendingAppId = appId
        pendingForceApp = !!keyword
        pendingKeyword = keyword ?? ''
    }
    if (open.value) {
        // 已经开着时再按快捷键：总是聚焦输入框
        panel.value?.focus(true)
        return
    }
    open.value = true
}

// 回到上次的浏览位置（关键词、结果都保留着；空窗时再对账一次当前所在应用）
function onOpened() {
    panel.value?.syncContextApp(pendingAppId || currentMicroAppId(route), pendingForceApp)
    if (pendingKeyword) {
        panel.value?.setKeyword(pendingKeyword)
    }
    pendingAppId = ''
    pendingForceApp = false
    pendingKeyword = ''
    panel.value?.setScrollTop(scrollTop)
    panel.value?.focus()
}

function hide() {
    scrollTop = panel.value?.getScrollTop() ?? 0
    open.value = false
}

watch(() => windowState.portrait, portrait => {
    if (portrait && open.value) {
        hide()
    }
})

// 弹窗开着时 App WebView 不跟着拖动
let unlock: (() => void) | null = null
watch(open, value => {
    unlock?.()
    unlock = value ? lockAppScroll() : null
    searchViewing.modalOpen = value
})

onScopeDispose(registerCommand('search.open', keyword => show(keyword)))
onScopeDispose(() => unlock?.())
</script>

<template>
    <DooModal :open="open" :width="768" placement="top" keep-alive bare class="max-w-[90%]" @update:open="value => value || hide()" @opened="onOpened">
        <SearchPanel ref="panel" @close="hide" @leave="hide" />
    </DooModal>
</template>
