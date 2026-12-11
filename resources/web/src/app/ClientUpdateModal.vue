<script setup lang="ts">
/**
 * 客户端更新窗口（Electron）：新版本下载好后弹出，或从用户菜单「更新客户端」打开
 * - 版本号对比、更新说明（Markdown）；「稍后」关闭，「立即更新」（mac 为「重新启动」）退出并安装
 */
import {ref} from 'vue'
import {$L} from '@/i18n'
import {electronSend} from '@/platform/electron'
import {env} from '@/platform/env'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useVersionStore} from '@/system/version'
import {clientUpdateOpen} from './version-check'

// 按钮先转一下圈再交给主进程（主进程会关掉所有窗口）
const INSTALL_DELAY = 300

const version = useVersionStore()
const installing = ref(false)
const isMac = env.platform === 'mac'
const currentVersion = window.systemInfo.version

function install() {
    installing.value = true
    setTimeout(() => {
        electronSend('updateQuitAndInstall', {updateTitle: $L('正在安装更新，请稍候...')})
    }, INSTALL_DELAY)
}
</script>

<template>
    <DooModal v-model:open="clientUpdateOpen" :closable="false">
        <template #header>
            <span class="mr-1.5 align-middle">{{ $L('发现客户端新版本') }}</span>
            <DooTag type="warning" class="align-middle">v{{ currentVersion }} -&gt; v{{ version.clientNewVersion }}</DooTag>
        </template>
        <div v-if="isMac" class="-mt-3 mb-3 text-[12px] leading-5.5 text-text-3">{{ $L('离最新版本只有一步之遥了！重新启动应用即可完成更新。') }}</div>
        <DooScrollbar class="mb-4 max-h-[min(55vh,460px)]">
            <MarkdownView :text="version.clientUpdateNote" />
        </DooScrollbar>
        <template #footer>
            <DooButton @click="clientUpdateOpen = false">{{ $L('稍后') }}</DooButton>
            <DooButton type="primary" :loading="installing" @click="install">{{ isMac ? $L('重新启动') : $L('立即更新') }}</DooButton>
        </template>
    </DooModal>
</template>
