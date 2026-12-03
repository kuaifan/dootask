<script setup lang="ts">
/**
 * 主题设置（设置子页 theme）：三张缩略图卡片平铺，点选后「提交」生效，「重置」回到当前主题
 * - 固定三列一行，窄了等比缩小，不折行
 * - 横屏卡片是桌面界面缩略图、名称「跟随系统」；竖屏三张等分一行，是手机界面缩略图、名称「系统」
 */
import {ref} from 'vue'
import {RadioGroupItem, RadioGroupRoot} from 'reka-ui'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {electronSend} from '@/platform/electron'
import {apiUrl} from '@/platform/url'
import {setThemeMode, themeLabel, themeMode, themeModes, type ThemeMode} from '@/system/theme'
import {toast} from '@/ui/toast'
import SettingForm from './SettingForm.vue'

const mode = ref(themeMode.value)

function submit() {
    setThemeMode(mode.value)
    toast.success($L('保存成功'))
    // Electron 预先建好的空窗口还是旧主题，让主进程重建
    electronSend('recreatePreloadPool')
}
</script>

<template>
    <SettingForm @submit="submit" @reset="mode = themeMode">
        <RadioGroupRoot
            :model-value="mode"
            :aria-label="$L('选择主题')"
            :class="windowState.portrait ? 'grid grid-cols-3 gap-3 rounded-xl bg-dashboard-fill p-4' : 'grid max-w-[544px] grid-cols-3 gap-5'"
            @update:model-value="value => mode = value as ThemeMode"
        >
            <RadioGroupItem
                v-for="item in themeModes"
                :key="item"
                :value="item"
                class="group/theme min-w-0 cursor-pointer text-center outline-none"
            >
                <img
                    :src="apiUrl(`../images/theme/${item}${windowState.portrait ? '-mobile' : ''}.svg`)"
                    alt=""
                    class="block w-full rounded-[10px] ring-1 ring-separator transition-shadow duration-150 group-focus-visible/theme:ring-focus-ring group-data-[state=checked]/theme:ring-2 group-data-[state=checked]/theme:ring-primary"
                    :class="windowState.portrait ? 'aspect-[9/14]' : 'aspect-[8/5]'"
                >
                <span class="mt-2.5 inline-flex max-w-full items-center gap-1.5 text-text-2 group-data-[state=checked]/theme:font-medium group-data-[state=checked]/theme:text-text" :class="windowState.portrait ? 'text-[13px]' : 'text-[14px]'">
                    <span class="flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px] border-text-4 group-data-[state=checked]/theme:border-primary">
                        <span class="size-2 scale-0 rounded-full bg-primary transition-transform duration-150 group-data-[state=checked]/theme:scale-100 motion-reduce:transition-none" />
                    </span>
                    <span class="truncate">{{ themeLabel(item, windowState.portrait) }}</span>
                </span>
            </RadioGroupItem>
        </RadioGroupRoot>
    </SettingForm>
</template>
