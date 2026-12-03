<script setup lang="ts">
/**
 * 加入项目页（外部打开邀请链接 manage/project/invite/:inviteId 或 ?code=）
 * - 手机浏览器打开时尝试唤起客户端（微信内不唤起）
 */
import {watch} from 'vue'
import {useRoute} from 'vue-router'
import {CircleCheck} from 'lucide-vue-next'
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import {isClient, isWechat} from '@/platform/env'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useProjectInvite} from './invite'

const route = useRoute()
const {loading, joining, already, project, load, join, goProject} = useProjectInvite()

usePageTitle(() => $L('加入项目'))

function wakeApp() {
    const ua = navigator.userAgent
    if (isClient || isWechat || !/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
        return
    }
    try {
        if (/Android/i.test(ua)) {
            window.open(`dootask://${route.fullPath}`)
        } else {
            window.location.href = `dootask://${route.fullPath}`
        }
    } catch {
        // 没装客户端
    }
}

watch(() => String(route.query['code'] ?? route.params['inviteId'] ?? ''), code => {
    void load(code)
    wakeApp()
}, {immediate: true})
</script>

<template>
    <div class="flex items-center justify-center">
        <DooSpin v-if="loading" />
        <div v-else class="max-w-[90%] rounded-lg border border-separator bg-surface-raised">
            <template v-if="project">
                <div class="truncate border-b border-separator px-4 py-3.5 text-[16px] leading-[22px] font-medium text-text">{{ project.name }}</div>
                <div class="p-4">
                    <div v-if="project.desc" class="max-h-[300px] max-w-[460px] min-w-[400px] overflow-auto select-text">
                        <MarkdownView plain :text="project.desc" />
                    </div>
                    <div v-else>{{ $L('暂无介绍') }}</div>
                    <div class="mt-6 flex items-center justify-center *:h-9 *:min-w-[120px]">
                        <DooButton v-if="already" type="primary" :icon="CircleCheck" @click="goProject">{{ $L('已加入') }}</DooButton>
                        <DooButton v-else type="primary" :loading="joining" @click="join">{{ $L('加入项目') }}</DooButton>
                    </div>
                </div>
            </template>
            <div v-else class="p-4">{{ $L('邀请地址不存在或已被删除！') }}</div>
        </div>
    </div>
</template>
