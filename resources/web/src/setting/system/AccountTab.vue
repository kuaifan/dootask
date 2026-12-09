<script setup lang="ts">
/**
 * 系统设置 · 帐号与安全：注册方式与邀请码、注册身份（临时帐号别名）、登录验证码、密码策略、传输加密
 */
import {$L} from '@/i18n'
import FormTip from './FormTip.vue'
import type {SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})

const TEMP_LIMITS = [
    $L('禁止查看共享所有人的文件。'),
    $L('禁止发起会话。'),
    $L('禁止创建群聊。'),
    $L('禁止拨打电话。'),
    $L('禁止打包下载文件。'),
]
</script>

<template>
    <DooForm :model="form">
        <DooFormItem :label="$L('允许注册')">
            <div class="w-full">
                <DooRadioGroup v-model="form.reg">
                    <DooRadio value="open">{{ $L('允许') }}</DooRadio>
                    <DooRadio value="invite">{{ $L('邀请码') }}</DooRadio>
                    <DooRadio value="close">{{ $L('禁止') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.reg === 'open'">{{ $L('允许：开放注册功能。') }}</FormTip>
                <FormTip v-else-if="form.reg === 'close'">{{ $L('禁止：关闭注册功能。') }}</FormTip>
                <template v-else>
                    <FormTip>{{ $L('邀请码：注册时需填写下方邀请码。') }}</FormTip>
                    <DooInput v-model="form.reg_invite" class="mt-2 max-w-[300px]">
                        <template #prepend>{{ $L('邀请码') }}</template>
                    </DooInput>
                </template>
            </div>
        </DooFormItem>
        <DooFormItem v-if="form.reg !== 'close'" :label="$L('注册身份')">
            <div class="w-full">
                <DooRadioGroup v-model="form.reg_identity">
                    <DooRadio value="normal">{{ $L('正常帐号') }}</DooRadio>
                    <DooRadio value="temp">{{ $L('临时帐号') }}</DooRadio>
                </DooRadioGroup>
                <DooInput v-if="form.reg_identity === 'temp'" v-model="form.temp_account_alias" class="mt-2 max-w-[300px]" :placeholder="$L('临时帐号')">
                    <template #prepend>{{ $L('别名') }}</template>
                </DooInput>
                <FormTip :title="$L('临时帐号')" :items="TEMP_LIMITS" />
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('登录验证码')">
            <div class="w-full">
                <DooRadioGroup v-model="form.login_code">
                    <DooRadio value="auto">{{ $L('自动') }}</DooRadio>
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.login_code === 'auto'">{{ $L('自动：密码输入错误后必须添加验证码。') }}</FormTip>
                <FormTip v-else-if="form.login_code === 'open'">{{ $L('开启：每次登录都需要图形验证码。') }}</FormTip>
                <FormTip v-else>{{ $L('关闭：不需要输入图形验证。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('密码策略')">
            <div class="w-full">
                <DooRadioGroup v-model="form.password_policy">
                    <DooRadio value="simple">{{ $L('简单') }}</DooRadio>
                    <DooRadio value="complex">{{ $L('复杂') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.password_policy === 'simple'">{{ $L('简单：大于或等于6个字符。') }}</FormTip>
                <FormTip v-else>{{ $L('复杂：大于或等于6个字符，包含数字、字母大小写或者特殊字符。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('传输加密')">
            <div class="w-full">
                <DooRadioGroup v-model="form.e2e_message">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.e2e_message === 'open'">{{ $L('开启：客户端与服务端之间的全部接口与实时推送将加密传输（不依赖 HTTPS）。') }}</FormTip>
                <FormTip v-else>{{ $L('关闭：数据按明文传输，建议部署 HTTPS 保护链路安全。') }}</FormTip>
            </div>
        </DooFormItem>
    </DooForm>
</template>
