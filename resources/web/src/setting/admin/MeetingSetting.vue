<script setup lang="ts">
/**
 * 会议设置（在线会议抽屉头部「会议设置」打开）：声网 AgoraIO 的开关、基本配置与可选的 RESTful Api
 */
import {$L} from '@/i18n'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import SectionTitle from '../system/SectionTitle.vue'
import {MEETING_DEFAULTS, useAdminSetting} from './admin-setting'

const {form, loading, submit, reset} = useAdminSetting('meeting', MEETING_DEFAULTS)

const TOKEN_GUIDE = 'https://docportal.shengwang.cn/cn/Agora%20Platform/token_server#%E8%8E%B7%E5%8F%96-app-id-%E5%8F%8A-app-%E8%AF%81%E4%B9%A6'
const RESTFUL_GUIDE = 'https://doc.shengwang.cn/doc/rtc/restful/get-started/enable-service#%E8%8E%B7%E5%8F%96%E5%AE%A2%E6%88%B7-id-%E5%92%8C%E5%AE%A2%E6%88%B7%E5%AF%86%E9%92%A5'
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <div v-else>
            <SectionTitle>{{ $L('AgoraIO 声网') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('会议功能')">
                    <DooRadioGroup v-model="form.open">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
            </DooForm>
            <template v-if="form.open === 'open'">
                <SectionTitle>{{ $L('基本配置') }}</SectionTitle>
                <FormTip class="mb-4">
                    <ul class="list-disc pl-4">
                        <li>{{ $L('基本配置') }}: {{ $L('用于生成会议频道。') }}</li>
                        <li>{{ $L('获取方式') }}: <a class="text-link hover:underline" :href="TOKEN_GUIDE" target="_blank" rel="noopener">Open Link</a></li>
                    </ul>
                </FormTip>
                <DooForm :model="form">
                    <DooFormItem label="App ID">
                        <DooInput v-model="form.appid" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem label="App certificate">
                        <DooInput v-model="form.app_certificate" type="password" :maxlength="255" />
                    </DooFormItem>
                </DooForm>
                <SectionTitle>RESTful Api（{{ $L('可选') }}）</SectionTitle>
                <FormTip class="mb-4">
                    <ul class="list-disc pl-4">
                        <li>RESTful Api: {{ $L('用于频道管理。') }} ({{ $L('比如') }}: {{ $L('结束会议室') }})</li>
                        <li>{{ $L('获取方式') }}: <a class="text-link hover:underline" :href="RESTFUL_GUIDE" target="_blank" rel="noopener">Open Link</a></li>
                    </ul>
                </FormTip>
                <DooForm :model="form">
                    <DooFormItem label="key">
                        <DooInput v-model="form.api_key" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem label="secret">
                        <DooInput v-model="form.api_secret" type="password" :maxlength="255" />
                    </DooFormItem>
                </DooForm>
            </template>
        </div>
    </SettingForm>
</template>
