<script setup lang="ts">
/**
 * 登录设备（设置子页 device）：列出登录过的设备，可让其他设备退出登录；列表变化后同步设置菜单里的设备数
 */
import {onMounted, ref} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {originUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {deviceIcon, deviceName, deviceOs, type LoginDevice} from './device'
import {serverInfo} from './server-info'

const devices = ref<LoginDevice[]>([])
const loading = ref(false)

async function load() {
    loading.value = true
    try {
        const {data} = await get<{list: LoginDevice[]}>('users/device/list')
        devices.value = data.list
        serverInfo.deviceCount = data.list.length
    } catch (error) {
        devices.value = []
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function logout(device: LoginDevice) {
    void dialog.confirm({
        title: $L('退出登录'),
        content: $L('是否在该设备上退出登录？'),
        okType: 'danger',
        onOk: async () => {
            const {msg} = await get('users/device/logout', {id: device.id})
            void load()
            return msg
        },
    })
}

/** 图标是单色 svg，用作遮罩、颜色跟随文字，深色下也能看清 */
function iconStyle(device: LoginDevice) {
    const url = `url("${originUrl(`images/device/${deviceIcon(device.detail)}.svg`)}")`
    return {maskImage: url, WebkitMaskImage: url}
}

onMounted(load)
</script>

<template>
    <div :class="windowState.portrait ? '' : 'px-10 py-6'">
        <div v-if="loading && devices.length === 0" class="flex justify-center p-6">
            <DooSpin />
        </div>
        <ul v-else class="flex flex-col" :class="windowState.portrait ? '' : 'gap-4'">
            <li
                v-for="device in devices"
                :key="device.id"
                class="flex items-center gap-3"
                :class="windowState.portrait
                    ? 'border-b border-separator p-5 last:border-b-0'
                    : 'rounded-[10px] border border-border p-6 hover:shadow-sm'"
            >
                <div class="flex h-6 items-center justify-center self-start">
                    <span class="size-5 bg-text mask-contain mask-center mask-no-repeat" :style="iconStyle(device)" />
                </div>
                <div class="flex min-w-0 flex-1 flex-col" :class="windowState.portrait ? 'gap-1' : 'gap-1.5'">
                    <div class="flex text-text" :class="windowState.portrait ? 'flex-col text-[15px] leading-6' : 'items-center gap-0.5 text-[16px] leading-6'">
                        <span class="font-medium">{{ deviceName(device.detail) }}</span>
                        <template v-if="deviceOs(device.detail)">
                            <span v-if="windowState.portrait" class="text-[14px] text-text-3">{{ deviceOs(device.detail) }}</span>
                            <span v-else class="ml-1">({{ deviceOs(device.detail) }})</span>
                        </template>
                    </div>
                    <div class="text-[14px] leading-[22px] text-text-3">
                        <DooPopover trigger="hover" placement="bottom-start">
                            <span class="cursor-pointer">{{ device.updated_at }}</span>
                            <template #content>
                                <div class="px-3 py-2 leading-[26px]">
                                    <p>{{ $L('登录时间') }}: {{ device.created_at }}</p>
                                    <p>{{ $L('更新时间') }}: {{ device.updated_at }}</p>
                                    <p>{{ $L('过期时间') }}: {{ device.expired_at }}</p>
                                </div>
                            </template>
                        </DooPopover>
                    </div>
                </div>
                <span v-if="device.is_current" class="text-text-2">{{ $L('当前设备') }}</span>
                <DooButton v-else @click="logout(device)">{{ $L('退出登录') }}</DooButton>
            </li>
        </ul>
    </div>
</template>
