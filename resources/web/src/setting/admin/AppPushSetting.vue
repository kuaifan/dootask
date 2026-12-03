<script setup lang="ts">
/**
 * APP 推送设置（应用中心「APP 推送」打开）：DooPush 用官方服务、自己的应用或关闭
 */
import {$L} from '@/i18n'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import SectionTitle from '../system/SectionTitle.vue'
import {APP_PUSH_DEFAULTS, useAdminSetting} from './admin-setting'

const {form, loading, submit, reset} = useAdminSetting('apppush', APP_PUSH_DEFAULTS)
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <div v-else>
            <SectionTitle>{{ $L('DooPush 推送') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('推送服务')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.doopush">
                            <DooRadio value="system">{{ $L('系统配置') }}</DooRadio>
                            <DooRadio value="custom">{{ $L('自定义') }}</DooRadio>
                            <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        </DooRadioGroup>
                        <FormTip v-if="form.doopush === 'system'">{{ $L('使用官方推送服务，无需配置。') }}</FormTip>
                        <FormTip v-else-if="form.doopush === 'custom'">{{ $L('使用自己的 DooPush 应用，需搭配自行打包的 App。') }}</FormTip>
                    </div>
                </DooFormItem>
                <template v-if="form.doopush === 'custom'">
                    <DooFormItem :label="$L('App ID')">
                        <DooInput v-model="form.doopush_app_id" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem :label="$L('App Secret')">
                        <DooInput v-model="form.doopush_app_secret" type="password" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem :label="$L('服务地址')">
                        <DooInput v-model="form.doopush_base_url" :maxlength="255" placeholder="https://doopush.com/api/v1" />
                    </DooFormItem>
                </template>
            </DooForm>
        </div>
    </SettingForm>
</template>
