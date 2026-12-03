<script setup lang="ts">
/**
 * 微信里打开项目邀请链接时，提示到浏览器打开（微信内置浏览器无法正常使用）
 */
import {ref, watch} from 'vue'
import {useRoute} from 'vue-router'
import {$L} from '@/i18n'
import {isWechat} from '@/platform/env'
import {apiUrl} from '@/platform/url'

const route = useRoute()
const show = ref(false)

if (isWechat) {
    watch(() => route.name, name => {
        show.value = name === 'manage-project-invite'
    })
}
</script>

<template>
    <div v-if="show" class="fixed inset-0 z-[9999] overflow-auto bg-viewer-bg px-2.5 py-[5px]">
        <img class="w-full" :src="apiUrl('../images/other/guide.png')" alt="">
        <div class="text-center">
            <DooButton size="large" class="px-[45px]" @click="show = false">{{ $L('忍心拒绝') }}</DooButton>
        </div>
    </div>
</template>
