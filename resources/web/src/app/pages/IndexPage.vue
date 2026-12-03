<script setup lang="ts">
/**
 * 根地址：已登录进仪表盘，未登录进登录页
 * 网页上地址形式和路由模式对不上时（hash 模式收到 /xxx 路径、history 模式收到 /#/xxx），整页改成正确形式
 */
import {onMounted} from 'vue'
import {useUserStore} from '@/user/store'
import {goForward} from '../navigation'
import {isHashRouter} from '../router'
import {userUrl} from '../user-url'

function misplacedUrl(): string | null {
    const {protocol, pathname, search, origin, href} = window.location
    if (!/^https?:$/i.test(protocol)) {
        return null
    }
    if (isHashRouter) {
        return pathname.length > 2 ? `${origin}/#${pathname}${search}` : null
    }
    return href.includes('/#/') ? href.replace('/#/', '/') : null
}

const redirect = misplacedUrl()
if (redirect) {
    window.location.href = userUrl(redirect)
}

const user = useUserStore()

onMounted(() => {
    if (!redirect) {
        goForward({name: user.userId > 0 ? 'manage-dashboard' : 'login'}, true)
    }
})
</script>

<template>
    <div />
</template>
