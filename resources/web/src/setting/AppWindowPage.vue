<script setup lang="ts">
/**
 * 应用窗口设置（设置子页 app-window，Electron）：页面型应用默认在独立窗口打开
 * - 只影响主窗口里打开的、允许弹出的页面型应用；面板、弹窗型应用仍在主窗口里
 * - 关闭时也可以 ⌘ / Ctrl + 点击应用入口临时在独立窗口打开
 */
import {reactive} from 'vue'
import {$L} from '@/i18n'
import {isMacOS} from '@/platform/env'
import {appWindowSettings, saveAppWindow} from '@/microapp/window-settings'
import {toast} from '@/ui/toast'
import SettingForm from './SettingForm.vue'

const model = reactive({...appWindowSettings.value})
const mod = isMacOS ? 'Command' : 'Ctrl'

function submit() {
    saveAppWindow(model)
    toast.success($L('保存成功'))
}

function reset() {
    Object.assign(model, appWindowSettings.value)
}
</script>

<template>
    <SettingForm :submit-text="$L('保存')" @submit="submit" @reset="reset">
        <DooForm :model="model">
            <DooFormItem :label="$L('独立窗口')">
                <div>
                    <DooSwitch v-model="model.standalone" />
                    <div class="mt-1 text-[13px] leading-5 text-text-3">{{ $L('开启后，页面型应用默认在独立窗口打开') }}</div>
                    <div class="mt-1 text-[13px] leading-5 text-text-3">{{ $L('按住 (*) 点击应用入口，也可以临时在独立窗口打开', mod) }}</div>
                </div>
            </DooFormItem>
        </DooForm>
    </SettingForm>
</template>
