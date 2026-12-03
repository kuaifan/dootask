<script setup lang="ts">
/**
 * 设置页左侧菜单（横屏）：当前子页高亮；登录设备带数量，更新日志 / 系统更新有新版本时带角标，版本后面是 App 的「检查更新」图标
 */
import {RefreshCw} from 'lucide-vue-next'
import {useRoute} from 'vue-router'
import {checkAppUpdate} from '@/app/app-update'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {useVersionStore} from '@/system/version'
import {clientVersion, openSetting} from './actions'
import type {SettingMenuItem} from './menu'
import {serverInfo} from './server-info'

defineProps<{menu: SettingMenuItem[]}>()

const route = useRoute()
const version = useVersionStore()

const ITEM = 'relative mx-0 my-[5px] flex cursor-pointer list-none items-center px-5 leading-[42px] whitespace-nowrap text-text-2 hover:bg-fill-hover'
</script>

<template>
    <ul class="pt-3 pl-8">
        <template v-for="item in menu" :key="item.path">
            <li v-if="item.divided" role="separator" class="mt-[10px] h-px list-none bg-separator" />
            <li
                :class="[ITEM, {'bg-fill-hover': route.name === `manage-setting-${item.path}`, 'mt-[10px]!': item.divided}]"
                @click="openSetting(item.path)"
            >
                <template v-if="item.path === 'version-show'">
                    <span v-tooltip.overflow class="min-w-0 flex-1 truncate">{{ item.name }}: {{ clientVersion() }}</span>
                    <button
                        v-if="isApp"
                        v-tooltip="$L('检查更新')"
                        type="button"
                        :aria-label="$L('检查更新')"
                        class="-mr-2 ml-2 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius-sm) text-primary hover:bg-fill-pressed"
                        @click.stop="checkAppUpdate(true)"
                    >
                        <DooIcon class="text-[16px]" :icon="RefreshCw" />
                    </button>
                </template>
                <template v-else>
                    <span v-tooltip.overflow class="min-w-0 flex-1 truncate">{{ item.name }}</span>
                    <span v-if="item.path === 'device' && serverInfo.deviceCount > 0" class="opacity-80">{{ serverInfo.deviceCount }}</span>
                    <DooBadge v-else-if="item.path === 'version' && version.clientNewVersion" size="small" :text="version.clientNewVersion" />
                    <DooBadge v-else-if="item.path === 'system-update' && version.systemNewVersion" size="small" :text="version.systemNewVersion" />
                </template>
            </li>
        </template>
    </ul>
</template>
