<script setup lang="ts">
/**
 * 邮件通知设置（应用中心「邮件通知」打开）：SMTP 服务器、注册验证与未读消息提醒、忽略的邮箱地址
 * - 「邮件发送测试」用当前填写（未保存）的 SMTP 配置发信，收件人只放在请求里
 */
import {Plus, Trash2} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {isEmail} from '@/utils/validate'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import SectionTitle from '../system/SectionTitle.vue'
import {EMAIL_DEFAULTS, MAX_TIME_RANGES, testEmail, useAdminSetting} from './admin-setting'

const {form, loading, submit, reset} = useAdminSetting('email', EMAIL_DEFAULTS)

function sendTest() {
    const current = form.value
    if (!current) {
        return
    }
    void dialog.input({
        title: $L('测试邮件'),
        placeholder: $L('请输入收件人地址'),
        onOk: value => {
            const to = value.trim()
            if (!to) {
                return $L('请输入收件人地址')
            }
            if (!isEmail(to)) {
                return $L('请输入正确的收件人地址')
            }
            return testEmail(current, to)
        },
    })
}

function setRange(index: number, value: string | string[]) {
    form.value?.msg_unread_time_ranges.splice(index, 1, Array.isArray(value) ? value : [])
}
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <div v-else>
            <SectionTitle>{{ $L('邮箱服务器设置') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('SMTP服务器')">
                    <DooInput v-model="form.smtp_server" />
                </DooFormItem>
                <DooFormItem :label="$L('端口')">
                    <DooInput v-model="form.port" :maxlength="20" />
                </DooFormItem>
                <DooFormItem :label="$L('帐号')">
                    <DooInput v-model="form.account" :maxlength="128" />
                </DooFormItem>
                <DooFormItem :label="$L('密码')">
                    <DooInput v-model="form.password" type="password" :maxlength="128" />
                </DooFormItem>
                <DooFormItem>
                    <DooButton @click="sendTest">{{ $L('邮件发送测试') }}</DooButton>
                </DooFormItem>
            </DooForm>

            <SectionTitle>{{ $L('邮件通知设置') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('开启注册验证')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.reg_verify">
                            <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                            <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        </DooRadioGroup>
                        <FormTip
                            v-if="form.reg_verify === 'open'"
                            :title="$L('开启后')"
                            :items="[$L('帐号需验证通过才可登录'), $L('修改邮箱和删除帐号需要邮箱验证码')]"
                        />
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('消息提醒')">
                    <DooRadioGroup v-model="form.notice_msg">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <template v-if="form.notice_msg === 'open'">
                    <DooFormItem :label="$L('通知时间')">
                        <div class="flex w-full flex-col gap-2">
                            <div v-for="(range, index) in form.msg_unread_time_ranges" :key="index" class="flex items-center gap-2">
                                <DooTimePicker
                                    class="min-w-0 flex-1"
                                    type="timerange"
                                    :model-value="range"
                                    :placeholder="$L('选择时间范围')"
                                    @update:model-value="setRange(index, $event)"
                                />
                                <DooButton
                                    v-if="form.msg_unread_time_ranges.length > 1"
                                    :icon="Trash2"
                                    :aria-label="$L('删除')"
                                    @click="form.msg_unread_time_ranges.splice(index, 1)"
                                />
                            </div>
                            <div>
                                <DooButton
                                    :icon="Plus"
                                    :disabled="form.msg_unread_time_ranges.length >= MAX_TIME_RANGES"
                                    @click="form.msg_unread_time_ranges.push([])"
                                >
                                    {{ $L('添加时间范围') }}
                                </DooButton>
                            </div>
                            <FormTip>{{ $L('仅在指定时间范围内发送邮件通知。') }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('未读个人消息')">
                        <DooInputNumber v-model="form.msg_unread_user_minute" class="w-40" :min="-1" :precision="0">
                            <template #append>{{ $L('分钟') }}</template>
                        </DooInputNumber>
                    </DooFormItem>
                    <DooFormItem :label="$L('未读群聊消息')">
                        <div class="w-full">
                            <DooInputNumber v-model="form.msg_unread_group_minute" class="w-40" :min="-1" :precision="0">
                                <template #append>{{ $L('分钟') }}</template>
                            </DooInputNumber>
                            <FormTip>{{ $L('未读消息超过指定时间后发送邮件通知，设为-1则不通知。') }}</FormTip>
                        </div>
                    </DooFormItem>
                </template>
            </DooForm>

            <SectionTitle>{{ $L('忽略邮箱地址') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('忽略邮箱')">
                    <div class="w-full">
                        <DooInput v-model="form.ignore_addr" type="textarea" :autosize="{minRows: 3, maxRows: 50}" />
                        <FormTip>{{ $L('不会向忽略的邮箱地址发送邮件，可使用换行分割多个地址。') }}</FormTip>
                    </div>
                </DooFormItem>
            </DooForm>
        </div>
    </SettingForm>
</template>
