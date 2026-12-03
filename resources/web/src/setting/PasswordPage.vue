<script setup lang="ts">
/**
 * 密码设置（设置子页 password）：要求改密码时顶部提示；确认密码随新密码重新校验
 */
import {reactive, ref, useTemplateRef, watch} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useUserStore, type UserInfo} from '@/user/store'
import SettingForm from './SettingForm.vue'

const user = useUserStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const loading = ref(false)
const model = reactive({oldpass: '', newpass: '', checkpass: ''})

const rules: FormRules = {
    oldpass: [
        {required: true, message: $L('请输入旧密码！')},
        {min: 6, message: $L('密码长度至少(*)位！', 6)},
    ],
    newpass: [
        {required: true, message: $L('请输入新密码！')},
        {min: 6, message: $L('密码长度至少(*)位！', 6)},
    ],
    checkpass: [
        {required: true, message: $L('请重新输入新密码！')},
        {validator: value => value === model.newpass || $L('两次密码输入不一致！')},
    ],
}

watch(() => model.newpass, () => {
    if (model.checkpass) {
        void form.value?.validateField('checkpass')
    }
})

async function submit() {
    if (!await form.value?.validate()) {
        return
    }
    loading.value = true
    try {
        const {data, msg} = await get<UserInfo>('users/editpass', {oldpass: model.oldpass, newpass: model.newpass})
        toast.success(msg)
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
    <SettingForm :loading="loading" @submit="submit" @reset="form?.resetFields()">
        <DooAlert v-if="user.info.changepass" class="mb-8" type="warning" show-icon>{{ $L('请先修改登录密码！') }}</DooAlert>
        <DooForm ref="form" :model="model" :rules="rules">
            <DooFormItem :label="$L('旧密码')" prop="oldpass">
                <DooInput v-model="model.oldpass" class="max-w-[460px]" type="password" />
            </DooFormItem>
            <DooFormItem :label="$L('新密码')" prop="newpass">
                <DooInput v-model="model.newpass" class="max-w-[460px]" type="password" />
            </DooFormItem>
            <DooFormItem :label="$L('确认新密码')" prop="checkpass">
                <DooInput v-model="model.checkpass" class="max-w-[460px]" type="password" />
            </DooFormItem>
        </DooForm>
    </SettingForm>
</template>
