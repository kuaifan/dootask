<script setup lang="ts">
/**
 * 修改邮箱（设置子页 email）：开启注册验证时要邮箱验证码；LDAP 用户不能改
 */
import {computed, onMounted, reactive, ref, useTemplateRef} from 'vue'
import {get} from '@/api/client'
import {alertApiError, toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useUserStore, type UserInfo} from '@/user/store'
import {fetchRegVerify, useEmailCode} from './email-code'
import SettingForm from './SettingForm.vue'

const user = useUserStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const {count, text: codeText, send: sendEmailCode, stop: stopCountdown} = useEmailCode(2)
const loading = ref(false)
const ready = ref(false)
const regVerify = ref(false)
const model = reactive({newEmail: '', code: ''})
const isLdap = computed(() => user.info.identity?.includes('ldap') ?? false)

const rules = computed<FormRules>(() => ({
    newEmail: [
        {required: true, message: $L('请输入新邮箱地址！')},
        {type: 'email', message: $L('请输入正确的邮箱地址！')},
    ],
    ...regVerify.value && {code: {required: true, message: $L('请输入邮箱验证码')}},
}))

onMounted(async () => {
    try {
        regVerify.value = await fetchRegVerify()
    } catch (error) {
        toastApiError(error)
    } finally {
        ready.value = true
    }
})

async function sendCode() {
    if (await form.value?.validateField('newEmail')) {
        await sendEmailCode(model.newEmail.trim())
    }
}

async function submit() {
    if (!await form.value?.validate()) {
        return
    }
    loading.value = true
    try {
        const {data, msg} = await get<UserInfo>('users/email/edit', {newEmail: model.newEmail.trim(), code: model.code})
        toast.success(msg)
        stopCountdown()
        await user.save(data)
        form.value?.resetFields()
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <div v-if="!ready" class="flex justify-center p-6"><DooSpin /></div>
    <SettingForm v-else :loading="loading" :disabled="isLdap" @submit="submit" @reset="form?.resetFields()">
        <DooAlert v-if="isLdap" class="mb-[18px]" type="warning">{{ $L('LDAP 用户禁止修改邮箱') }}</DooAlert>
        <DooForm ref="form" :model="model" :rules="rules" @submit="submit">
            <DooFormItem :label="$L('新邮箱地址')" prop="newEmail">
                <DooInput v-model="model.newEmail" class="max-w-[460px]" :disabled="isLdap" :placeholder="$L('输入新邮箱地址')" @enter="regVerify && sendCode()">
                    <template v-if="regVerify" #append>
                        <DooButton type="primary" :disabled="isLdap || count > 0" @click="sendCode">{{ codeText }}</DooButton>
                    </template>
                </DooInput>
            </DooFormItem>
            <DooFormItem v-if="regVerify" :label="$L('验证码')" prop="code">
                <DooInput v-model="model.code" class="max-w-[460px]" :disabled="isLdap" :placeholder="$L('输入邮箱验证码')" />
            </DooFormItem>
        </DooForm>
    </SettingForm>
</template>
