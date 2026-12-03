<script setup lang="ts">
/**
 * 设置里的签到子页 manage-setting-checkin（设置菜单里没有，AI 助手深链接用）
 */
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import CheckinContent from './CheckinContent.vue'

usePageTitle(() => $L('签到'))
</script>

<template>
    <div class="h-full w-full overflow-y-auto bg-surface">
        <CheckinContent class="max-w-[600px] p-6" />
    </div>
</template>
