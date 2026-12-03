<script setup lang="ts">
/**
 * 签到管理抽屉（应用中心「签到打卡」打开，宽 500）
 * 管理员在标题栏右边多一个「签到设置」，叠一层抽屉（宽 720）打开
 */
import {ref} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {Settings} from 'lucide-vue-next'
import {$L} from '@/i18n'
import CheckinSetting from '@/setting/admin/CheckinSetting.vue'
import {useUserStore} from '@/user/store'
import CheckinContent from './CheckinContent.vue'

const user = useUserStore()
const settingOpen = ref(false)
const fullscreen = useMediaQuery('(width < 768px)')
</script>

<template>
    <div class="px-5 pb-5">
        <div class="flex items-center justify-between gap-4" :class="fullscreen ? 'h-14 pr-9' : 'h-16 pr-11'">
            <div class="text-[20px] leading-none font-medium text-text">{{ $L('签到管理') }}</div>
            <DooButton v-if="user.isAdmin" type="primary" plain :icon="Settings" @click="settingOpen = true"><template v-if="!fullscreen">{{ $L('签到设置') }}</template></DooButton>
        </div>
        <CheckinContent />
        <DooDrawer v-model:open="settingOpen" :size="720">
            <template #title>{{ $L('签到设置') }}</template>
            <CheckinSetting />
        </DooDrawer>
    </div>
</template>
