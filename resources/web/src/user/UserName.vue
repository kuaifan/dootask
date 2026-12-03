<script setup lang="ts">
/**
 * 用户昵称：按 userid 取基础资料（同头像，先显示缓存）；传了 name 时直接显示它（如 AI 助手消息里带的昵称）
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import {useUserBasicStore} from './basic'

const {userid, name = ''} = defineProps<{
    userid: number
    name?: string
}>()

const basic = useUserBasicStore()

const text = computed(() => {
    if (name) {
        return name
    }
    if (userid === -1) {
        return $L('AI 助手')
    }
    return userid > 0 ? basic.request(userid)?.nickname ?? '' : ''
})
</script>

<template>
    <span>{{ text }}</span>
</template>
