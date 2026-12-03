<script setup lang="ts">
/**
 * 创建用户：邮箱（可标记已认证）、昵称、初始密码（可要求首次登录修改）、职位、所属部门
 * 邮箱、昵称、初始密码缺一提示一句，不逐项校验
 */
import {ref, watch} from 'vue'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import DepartmentSelect from './DepartmentSelect.vue'
import type {TeamDepartmentNode} from './team'

const {departments} = defineProps<{
    departments: TeamDepartmentNode[]
}>()

const emit = defineEmits<{
    created: []
}>()

type CreateForm = {
    email: string
    email_verity: boolean
    nickname: string
    password: string
    changepass: boolean
    profession: string
    department: number[]
}

const emptyForm = (): CreateForm => ({email: '', email_verity: true, nickname: '', password: '', changepass: true, profession: '', department: []})

const open = defineModel<boolean>('open', {default: false})
const form = ref<CreateForm>(emptyForm())
const loading = ref(false)

watch(open, value => {
    if (value) {
        form.value = emptyForm()
    }
})

async function submit() {
    const {email, email_verity, nickname, password, changepass, profession, department} = form.value
    if (!email || !nickname || !password) {
        toast.warning($L('邮箱、昵称、初始密码均为必填'))
        return
    }
    loading.value = true
    try {
        await post('users/createuser', {
            email,
            nickname,
            password,
            changepass: changepass ? 1 : 0,
            email_verity: email_verity ? 1 : 0,
            profession,
            department,
        })
        toast.success($L('创建成功'))
        open.value = false
        emit('created')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('创建用户')">
        <DooForm :model="form" @submit="submit">
            <DooFormItem :label="$L('邮箱')" required>
                <div class="w-full">
                    <DooInput v-model="form.email" clearable :placeholder="$L('请输入邮箱')" />
                    <DooCheckbox v-model="form.email_verity" class="mt-2">{{ $L('标记邮箱为已认证') }}</DooCheckbox>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('昵称')" required>
                <DooInput v-model="form.nickname" clearable :placeholder="$L('请输入昵称')" />
            </DooFormItem>
            <DooFormItem :label="$L('初始密码')" required>
                <div class="w-full">
                    <DooInput v-model="form.password" type="password" clearable :placeholder="$L('请输入初始密码')" />
                    <DooCheckbox v-model="form.changepass" class="mt-2">{{ $L('员工首次登录需修改密码') }}</DooCheckbox>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('职位')">
                <DooInput v-model="form.profession" clearable :maxlength="20" :placeholder="$L('请输入职位/职称')" />
            </DooFormItem>
            <DooFormItem :label="$L('所属部门')">
                <DepartmentSelect v-model="form.department" :departments="departments" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('创建') }}</DooButton>
        </template>
    </DooModal>
</template>
