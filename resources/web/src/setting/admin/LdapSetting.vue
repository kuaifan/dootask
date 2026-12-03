<script setup lang="ts">
/**
 * LDAP 设置（应用中心「LDAP」打开）：启用后可用 LDAP 帐号密码登录；「测试链接」用当前填写的配置验证
 */
import {ref} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import {LDAP_DEFAULTS, type LdapLoginAttr, testLdap, useAdminSetting} from './admin-setting'

const {form, loading, submit, reset} = useAdminSetting('thirdaccess', LDAP_DEFAULTS)
const testing = ref(false)

const LOGIN_ATTRS: LdapLoginAttr[] = ['cn', 'uid', 'mail', 'sAMAccountName', 'userPrincipalName']

async function test() {
    if (!form.value || testing.value) {
        return
    }
    testing.value = true
    try {
        toast.success(await testLdap(form.value))
    } catch (error) {
        alertApiError(error)
    } finally {
        testing.value = false
    }
}
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <DooForm v-else :model="form">
            <DooFormItem :label="$L('启用 LDAP 认证')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.ldap_open">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip>{{ $L('开启后可以直接使用 LDAP 帐号密码登录') }}</FormTip>
                </div>
            </DooFormItem>
            <template v-if="form.ldap_open === 'open'">
                <DooFormItem :label="$L('LDAP 地址')">
                    <div class="w-full">
                        <DooInput v-model="form.ldap_host" />
                        <FormTip>{{ $L('例如') }}: 192.168.1.200、www.ldap.com</FormTip>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('LDAP 端口')">
                    <DooInputNumber v-model="form.ldap_port" class="w-40" :min="1" :max="65535" :precision="0" :placeholder="`${$L('默认')}: 389`" />
                </DooFormItem>
                <DooFormItem label="Base DN">
                    <DooInput v-model="form.ldap_base_dn" />
                </DooFormItem>
                <DooFormItem label="User DN">
                    <DooInput v-model="form.ldap_user_dn" />
                </DooFormItem>
                <DooFormItem :label="$L('密码')">
                    <DooInput v-model="form.ldap_password" type="password" />
                </DooFormItem>
                <DooFormItem :label="$L('登录属性')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.ldap_login_attr">
                            <DooRadio v-for="attr in LOGIN_ATTRS" :key="attr" :value="attr">{{ attr }}</DooRadio>
                        </DooRadioGroup>
                        <FormTip>{{ $L('用于匹配登录用户名的 LDAP 属性，Active Directory 请选择 sAMAccountName') }}</FormTip>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('同步本地帐号')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.ldap_sync_local">
                            <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                            <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        </DooRadioGroup>
                        <FormTip>{{ $L('开启同步本地帐号登录后将同步到 LDAP 服务器') }}</FormTip>
                    </div>
                </DooFormItem>
                <DooFormItem>
                    <DooButton :loading="testing" @click="test">{{ $L('测试链接') }}</DooButton>
                </DooFormItem>
            </template>
        </DooForm>
    </SettingForm>
</template>
