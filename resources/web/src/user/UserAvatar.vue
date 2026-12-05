<script setup lang="ts">
/**
 * 用户头像：按 userid 取基础资料（先显示缓存，过期再查），带在线状态点
 * - 有头像图显示图片；系统默认头像（/avatar.png）不显示图片，改显示主色底的名字首字（中文 1 个字，其他 2 个字符）
 * - 状态点：在线、自己、机器人为主色，离线为警告色；离职、删除的用户盖一层半透明，不显示状态点
 * - userid -1 是 AI 助手（不显示状态点）
 */
import {computed, ref, watch} from 'vue'
import {useUserBasicStore, type UserBasic} from './basic'
import {useUserStore} from './store'
import {$L} from '@/i18n'
import {originUrl} from '@/platform/url'

const {userid, size = 32, dot = true} = defineProps<{
    userid: number
    size?: number
    /** 显示状态点 */
    dot?: boolean
}>()

const basic = useUserBasicStore()
const userStore = useUserStore()
const imgError = ref(false)

const valid = computed(() => userid === -1 || (userid > 0 && userStore.userId > 0))

const user = computed<UserBasic | undefined>(() => {
    if (userid === -1) {
        return {userid: -1, nickname: $L('AI 助手'), userimg: originUrl('images/avatar/default_assistant.png')}
    }
    return userid > 0 && userStore.userId > 0 ? basic.request(userid) : undefined
})

watch(() => user.value?.userimg, () => {
    imgError.value = false
})

const showImg = computed(() => !!user.value?.userimg && !user.value.userimg.endsWith('/avatar.png') && !imgError.value)
const isDefaultImg = computed(() => !!user.value?.userimg?.includes('/avatar'))
const online = computed(() => userid === userStore.userId || !!user.value?.online || !!user.value?.bot)
const inactive = computed(() => !!user.value?.disable_at || !!user.value?.delete_at)

const initials = computed(() => {
    const nickname = user.value?.nickname
    if (!nickname) {
        return 'D'
    }
    const value = nickname.substring(0, 2)
    return (/^[一-龥]+$/.test(value) ? value.substring(0, 1) : value) || 'D'
})

/** 状态点、首字按 32px 头像设计，其他尺寸等比缩放（最大 1.25 倍） */
const scale = computed(() => size === 32 ? undefined : {transform: `scale(${Math.min(1.25, size / 32)})`})
</script>

<template>
    <div v-if="valid" class="relative inline-flex shrink-0 items-center rounded-full" :title="user?.nickname">
        <template v-if="user">
            <em
                v-if="dot && userid !== -1 && !user.disable_at"
                class="absolute right-0 bottom-0 z-0 size-2 origin-bottom-right rounded-full border border-surface"
                :class="user.delete_at ? 'bg-text-4' : online ? 'bg-primary' : 'bg-warning'"
                :style="scale"
            />
            <DooAvatar
                :src="showImg ? user.userimg : ''"
                :size="size"
                :class="showImg ? (isDefaultImg && 'bg-transparent') : 'bg-primary'"
                @error="imgError = true"
            >
                <span class="inline-block text-[15px] leading-[inherit]" :style="scale">{{ initials }}</span>
            </DooAvatar>
            <div
                v-if="inactive"
                class="absolute inset-0 rounded-full bg-surface/50 opacity-80"
                :class="user.delete_at && '-rotate-45'"
            />
        </template>
        <span
            v-else
            class="inline-block shrink-0 rounded-full bg-skeleton"
            :style="{width: `${size}px`, height: `${size}px`}"
        />
    </div>
</template>
