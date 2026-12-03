<script setup lang="ts">
/**
 * 应用独立页 /single/apps/:name：弹出成独立窗口的应用（配置从 cacheMicroApps 按 name 取最近一条）
 * - iframe-test：管理员调试用，用 ?url= 或输入的地址打开（不接 SDK）
 */
import {onMounted} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {$L} from '@/i18n'
import {appWindowSend} from '@/platform/app-window'
import {idbGet} from '@/storage/idb'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {showMicroApp} from './host'
import {DEFAULT_WINDOW} from './menus'
import MicroAppHost from './MicroAppHost.vue'

const route = useRoute()
const router = useRouter()

function promptUrl(): Promise<string | null> {
    return dialog.input({
        title: $L('请输入 URL'),
        placeholder: 'https://example.com',
        autofocus: true,
        onOk: value => value.trim() ? undefined : $L('URL不能为空'),
    }).then(value => value?.trim() || null)
}

async function openIframeTest() {
    if (!useUserStore().isAdmin) {
        void dialog.error($L('仅管理员可使用此功能'))
        return
    }
    let url = typeof route.query.url === 'string' ? route.query.url : ''
    if (!url) {
        url = await promptUrl() ?? ''
        if (!url) {
            return
        }
        void router.replace({query: {...route.query, url}})
    }
    if (!URL.canParse(url)) {
        void dialog.error($L('URL格式不正确'))
        return
    }
    await showMicroApp({
        id: 'iframe-test',
        key: '',
        name: 'iframe-test',
        title: 'iframe-test',
        url,
        query: {},
        origin: new URL(url).origin,
        origins: [],
        presentation: 'page',
        window: {...DEFAULT_WINDOW},
        chrome: 'default',
        popout: false,
        external: false,
        capsuleMenus: [],
        capsulePosition: {},
        badge_clear_on_open: false,
        transient: false,
        sdk: false,
    })
}

onMounted(async () => {
    const name = typeof route.params.name === 'string' ? route.params.name : ''
    if (name === 'iframe-test') {
        await openIframeTest()
        return
    }
    const app = (await idbGet('cacheMicroApps') ?? []).findLast(item => item.name === name)
    if (!app) {
        // App 应用窗口的原生加载层要撤掉，不然盖住提示
        appWindowSend('loading', {loading: false})
        void dialog.error($L('应用不存在'))
        return
    }
    await showMicroApp(app)
})
</script>

<template>
    <MicroAppHost window-type="popout" />
</template>
