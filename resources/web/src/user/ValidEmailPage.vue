<script setup lang="ts">
/**
 * 邮箱验证页 /single/valid/email?code=…（验证邮件里的链接）
 * - 进页面用 code 验证；成功后"返回首页"（已登录去仪表盘，否则去登录页）
 * - 链接已失效（data.code 为 2）直接去首页；其余失败显示原因
 */
import {onMounted, ref} from 'vue'
import {useRoute} from 'vue-router'
import {ApiError, post} from '@/api/client'
import {goForward} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import {useUserStore} from './store'

const route = useRoute()
const user = useUserStore()

const status = ref<'loading' | 'success' | 'error'>('loading')
const errorText = ref('')

usePageTitle(() => $L('验证邮箱'))

onMounted(async () => {
    try {
        await post('users/email/verification', {code: String(route.query['code'] ?? '')})
        status.value = 'success'
    } catch (error) {
        if (!(error instanceof ApiError)) {
            throw error
        }
        if ((error.data as {code?: number} | null)?.code === 2) {
            goForward({name: 'index'}, true)
            return
        }
        errorText.value = error.message
        status.value = 'error'
    }
})

function goHome() {
    goForward({name: user.userId > 0 ? 'manage-dashboard' : 'login'}, true)
}
</script>

<template>
    <main class="flex h-dvh items-center justify-center bg-bg p-4">
        <section class="w-[500px] max-w-full rounded-xl bg-surface px-4 pt-1 pb-5">
            <h1 class="border-b border-separator px-4 py-3.5 text-[16px] font-medium text-text">{{ $L('验证邮箱') }}</h1>
            <div v-if="status === 'loading'" class="flex justify-center pt-6 pb-2"><DooSpin /></div>
            <div v-else class="p-2.5 text-[14px] text-text">
                <template v-if="status === 'success'">
                    <p>{{ $L('您的邮箱已通过验证') }}</p>
                    <p>{{ $L('今后您可以通过此邮箱重置您的帐号密码') }}</p>
                </template>
                <p v-else>{{ errorText }}</p>
            </div>
            <DooButton v-if="status === 'success'" type="primary" block @click="goHome">{{ $L('返回首页') }}</DooButton>
        </section>
    </main>
</template>
