<script setup lang="ts">
/**
 * 删除帐号（设置子页 delete，仅官方服务器的 App 有入口）
 * - 开启注册验证时填邮箱验证码，否则填登录密码
 * - 两步提交：先以 warning 校验，通过后弹出风险说明，确认后以 confirm 删除，然后退出登录
 */
import {computed, onMounted, reactive, ref, useTemplateRef} from 'vue'
import {get} from '@/api/client'
import {alertApiError, toastApiError} from '@/api/feedback'
import {signOut} from '@/app/session'
import {$L} from '@/i18n'
import {useSystemStore} from '@/system/settings'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {fetchRegVerify, useEmailCode} from './email-code'
import SettingForm from './SettingForm.vue'

const user = useUserStore()
const system = useSystemStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const {count, text: codeText, send: sendEmailCode} = useEmailCode(3)
const loading = ref(false)
const ready = ref(false)
const regVerify = ref(false)
const warningShow = ref(false)
const model = reactive({email: user.info.email ?? '', code: '', password: '', reason: ''})
const appTitle = computed(() => system.settings.system_alias || window.systemInfo.title || 'DooTask')

const rules = computed<FormRules>(() => ({
    email: [
        {required: true, message: $L('请输入邮箱帐号')},
        {type: 'email', message: $L('请输入正确的邮箱地址！')},
    ],
    ...regVerify.value
        ? {code: {required: true, message: $L('请输入邮箱验证码')}}
        : {password: {required: true, message: $L('请输入登录密码')}},
}))

const NOTICES = [
    $L('1、您将无法查看该帐号内的任何信息，包括帐号信息、文件记录、聊天记录、项目信息、团队成员信息等。'),
    $L('2、若你是团队的所有者，请在删除您的帐号前转移所有权。例如该帐号所创建的项目（可将项目移交他人或删除项目）以及文件夹。'),
    $L('3、您将退出所有群聊，无法查到过往消息和人员。'),
    $L('4、请保证帐号未被暂停使用。'),
]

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
    if (await form.value?.validateField('email')) {
        await sendEmailCode(model.email.trim())
    }
}

async function submit(type: 'warning' | 'confirm') {
    if (!await form.value?.validate()) {
        return
    }
    loading.value = true
    try {
        const {msg} = await get('users/delete/account', {...model, email: model.email.trim(), type})
        if (type === 'warning') {
            warningShow.value = true
            return
        }
        warningShow.value = false
        toast.success(msg)
        await signOut(false)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <div v-if="!ready" class="flex justify-center p-6"><DooSpin /></div>
    <SettingForm v-else :loading="loading" @submit="submit('warning')" @reset="form?.resetFields()">
        <DooForm ref="form" :model="model" :rules="rules">
            <DooFormItem :label="$L('帐号')" prop="email">
                <DooInput
                    v-model="model.email"
                    class="max-w-[460px]"
                    :placeholder="regVerify ? $L('请输入邮箱') : $L('请输入邮箱帐号')"
                    @enter="regVerify && sendCode()"
                >
                    <template v-if="regVerify" #append>
                        <DooButton type="primary" :disabled="count > 0" @click="sendCode">{{ codeText }}</DooButton>
                    </template>
                </DooInput>
            </DooFormItem>
            <DooFormItem v-if="regVerify" :label="$L('邮箱验证码')" prop="code">
                <DooInput v-model="model.code" class="max-w-[460px]" :placeholder="$L('请输入邮箱验证码')" />
            </DooFormItem>
            <DooFormItem v-else :label="$L('登录密码')" prop="password">
                <DooInput v-model="model.password" class="max-w-[460px]" type="password" :placeholder="$L('请输入登录密码')" />
            </DooFormItem>
            <DooFormItem :label="$L('删除原因')">
                <DooInput v-model="model.reason" class="max-w-[460px]" type="textarea" :autosize="{minRows: 4, maxRows: 8}" :placeholder="$L('请输入删除原因')" />
            </DooFormItem>
        </DooForm>
        <DooModal v-model:open="warningShow" :title="$L('删除(*)帐号', appTitle)">
            <div class="text-[16px] font-medium text-danger">{{ $L('帐号删除后，该帐号将无法正常登录且无法恢复，帐号下的所有数据也将被删除。') }}</div>
            <div class="mt-[15px]">
                <div class="my-2.5">{{ $L('删除前，请确认以下事项：') }}</div>
                <div v-for="text in NOTICES" :key="text" class="my-2.5">{{ text }}</div>
            </div>
            <template #footer>
                <DooButton type="danger" :loading="loading" @click="submit('confirm')">{{ $L('已清楚风险，确定删除') }}</DooButton>
            </template>
        </DooModal>
    </SettingForm>
</template>
