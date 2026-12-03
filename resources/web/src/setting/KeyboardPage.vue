<script setup lang="ts">
/**
 * 键盘设置（设置子页 keyboard）
 * - Electron：截图快捷键（Ctrl/⌘ + Shift + 一个字母或数字）、只读的快捷键说明、桌面端发送方式
 * - App：键盘上的发送按钮开关（原生会话窗口也读这个值）
 * - 保存后 Electron 会按新的截图快捷键重新绑定（见 electron-shell）
 */
import {reactive, useTemplateRef} from 'vue'
import {$L} from '@/i18n'
import {isApp, isElectron, isMacOS} from '@/platform/env'
import {saveKeyboard, keyboardSettings} from '@/system/keyboard'
import {useMicroAppStore} from '@/microapp/store'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import SettingForm from './SettingForm.vue'

const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const microApp = useMicroAppStore()
const mod = isMacOS ? 'Command' : 'Ctrl'
const alt = isMacOS ? 'Option' : 'Alt'

function initial() {
    const {screenshot_key, send_button_app, send_button_desktop} = keyboardSettings.value
    return {screenshot_key: screenshot_key.toUpperCase(), send_button_app, send_button_desktop}
}

const model = reactive(initial())

const rules: FormRules = {
    screenshot_key: {pattern: /^[A-Z0-9]$/, message: $L('只能输入字母或数字')},
}

/** 只留最后输入的一个字符：已有按键时直接输入新键即可替换 */
function lastKey(text: string): string {
    return text.trim().slice(-1).toUpperCase()
}

const SHORTCUTS = [
    {label: $L('新建任务'), key: 'N'},
    {label: $L('新建项目'), key: 'B'},
    {label: $L('新会议'), key: 'J'},
    {label: $L('设置'), key: ','},
]

async function submit() {
    if (!await form.value?.validate()) {
        return
    }
    saveKeyboard({...model, screenshot_key: model.screenshot_key.toLowerCase()})
    toast.success($L('保存成功'))
}

function reset() {
    Object.assign(model, initial())
    form.value?.clearValidate()
}

const PLUS = 'pr-3 pl-2 opacity-50'
</script>

<template>
    <SettingForm :submit-text="$L('保存')" @submit="submit" @reset="reset">
        <DooForm ref="form" :model="model" :rules="rules">
            <template v-if="isElectron">
                <DooFormItem :label="$L('截图快捷键')" prop="screenshot_key">
                    <div class="flex items-center">
                        {{ mod }}<span :class="PLUS">+</span>Shift<span :class="PLUS">+</span>
                        <DooInput v-model="model.screenshot_key" class="w-15!" :maxlength="2" :parser="lastKey" />
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('下载内容')">
                    {{ mod }}<span :class="PLUS">+</span>{{ alt }}<span :class="PLUS">+</span>L
                </DooFormItem>
                <DooFormItem v-if="microApp.assistantVisible" :label="$L('AI 助手')">
                    {{ mod }}<span :class="PLUS">+</span>I
                </DooFormItem>
                <DooFormItem v-for="item in SHORTCUTS" :key="item.key" :label="item.label">
                    {{ mod }}<span :class="PLUS">+</span>{{ item.key }}
                </DooFormItem>
                <DooFormItem :label="$L('发送按钮')">
                    <DooRadioGroup v-model="model.send_button_desktop" vertical>
                        <DooRadio value="enter">{{ $L('(*) 发送', 'Enter') }}</DooRadio>
                        <DooRadio value="button">
                            {{ mod }}<span :class="PLUS">+</span>{{ $L('(*) 发送', 'Enter') }}
                        </DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
            </template>
            <DooFormItem v-else-if="isApp" :label="$L('发送按钮')">
                <div>
                    <DooRadioGroup v-model="model.send_button_app">
                        <DooRadio value="button">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="enter">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <div class="mt-1 text-[13px] leading-5 text-text-3">{{ $L('开启后，发送消息时键盘上的发送按钮会被替换成换行') }}</div>
                </div>
            </DooFormItem>
        </DooForm>
    </SettingForm>
</template>
