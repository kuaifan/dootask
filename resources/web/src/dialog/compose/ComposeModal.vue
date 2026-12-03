<script setup lang="ts">
/**
 * 发起接龙 / 投票的弹窗外壳
 * - 宽屏：普通弹窗，底部"取消 / 发送"
 * - 窄屏：全屏，顶部标题栏"取消 / 标题 / 发送"（发送不可用时变灰，发送中转圈）
 * - 正文开头：来自哪个会话（发起时）、"由 某人 发起……"
 */
import {LoaderCircle} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {useNarrow} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'

defineProps<{
    title: string
    /** 来自的会话名（发起时显示） */
    source?: string
    /** 发起人 */
    creator: number
    /** 发起人后面的文字（"发起"、"发起，参与接龙目前共 N 人"） */
    creatorText: string
    /** 没有改动时不能发送 */
    disabled?: boolean
    loading?: boolean
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    send: []
    opened: []
}>()

defineSlots<{
    default?(): unknown
}>()

const narrow = useNarrow()
</script>

<template>
    <DooModal v-model:open="open" :title="narrow ? undefined : title" :bare="narrow" :fullscreen="narrow" @opened="emit('opened')">
        <div v-if="narrow" class="relative flex h-[50px] shrink-0 items-center justify-between px-2 text-[16px]">
            <button type="button" class="relative z-1 flex h-10 cursor-pointer items-center rounded-[20px] px-2 text-text-2 active:bg-fill-hover" @click="open = false">{{ $L('取消') }}</button>
            <span class="pointer-events-none absolute inset-x-[100px] truncate text-center text-[17px] font-semibold text-text">{{ title }}</span>
            <button
                type="button"
                class="relative z-1 flex h-10 cursor-pointer items-center gap-1.5 rounded-[20px] px-2 font-medium text-primary active:bg-fill-hover disabled:cursor-default disabled:text-text-4 disabled:active:bg-transparent"
                :disabled="disabled || loading"
                @click="emit('send')"
            >
                <DooIcon v-if="loading" :icon="LoaderCircle" class="animate-spin-slow text-[14px]" />
                {{ $L('发送') }}
            </button>
        </div>
        <div class="text-text" :class="{'min-h-0 flex-1 overflow-auto overscroll-contain px-4 pt-2.5 pb-4': narrow}">
            <div v-if="source">{{ $L('来自') }} <span class="text-primary">{{ source }}</span></div>
            <div class="mt-2.5 mb-5 flex min-w-0 items-center gap-1.5">
                <span class="shrink-0">{{ $L('[initiator_label].由') }}</span>
                <UserAvatar :userid="creator" :size="22" :dot="false" class="shrink-0" />
                <UserName :userid="creator" class="min-w-0 truncate" />
                <span class="shrink-0">{{ creatorText }}</span>
            </div>
            <slot />
        </div>
        <template v-if="!narrow" #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" :disabled="disabled" @click="emit('send')">{{ $L('发送') }}</DooButton>
        </template>
    </DooModal>
</template>
