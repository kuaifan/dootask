<script setup lang="ts">
/**
 * 带 token 免登录：/token?token=xxx&from=回跳地址（token 启动时已从地址栏取走，见 launch.ts）
 */
import {onMounted} from 'vue'
import {useRoute} from 'vue-router'
import {fetchUserInfo} from '@/user/api'
import {launchToken} from '../launch'
import {goForward} from '../navigation'
import {signIn} from '../session'

const route = useRoute()

async function enter(token: string): Promise<void> {
    await signIn(await fetchUserInfo(token))
    const from = route.query['from']
    if (typeof from === 'string' && from) {
        window.location.replace(decodeURIComponent(from))
    } else {
        goForward({name: 'manage-dashboard'}, true)
    }
}

onMounted(() => {
    if (!launchToken) {
        goForward({name: 'login'}, true)
        return
    }
    enter(launchToken).catch(() => goForward({name: 'login'}, true))
})
</script>

<template>
    <div class="flex min-h-dvh items-center justify-center">
        <DooSpin />
    </div>
</template>
