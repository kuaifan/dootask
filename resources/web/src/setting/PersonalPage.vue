<script setup lang="ts">
/**
 * 个人设置（设置子页 personal）：头像、电话、昵称、职位、生日、地址、简介，个性标签预览与管理
 * - 生日、地址、简介、标签来自扩展资料（users/extra）；默认头像（地址含 /avatar）算未设置
 * - 提交后刷新用户信息并强制重新拉扩展资料；重置恢复到上次载入的值
 */
import {computed, onMounted, reactive, ref, useTemplateRef, watch} from 'vue'
import {alertApiError, toastApiError} from '@/api/feedback'
import {refreshUserInfo} from '@/app/session'
import {$L} from '@/i18n'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import type {ImageValue} from '@/upload/image'
import ImageUpload from '@/upload/ImageUpload.vue'
import {editUserData} from '@/user/api'
import {useUserExtraStore} from '@/user/extra'
import {useUserStore} from '@/user/store'
import UserTagsPreview from '@/user/UserTagsPreview.vue'
import SettingForm from './SettingForm.vue'

interface PersonalModel {
    userimg: ImageValue[]
    tel: string
    nickname: string
    profession: string
    birthday: string
    address: string
    introduction: string
}

const user = useUserStore()
const extras = useUserExtraStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const loading = ref(false)
const model = reactive<PersonalModel>({userimg: [], tel: '', nickname: '', profession: '', birthday: '', address: '', introduction: ''})

const extra = computed(() => extras.extras.get(user.userId))

const rules = computed<FormRules>(() => ({
    tel: [
        {required: true, message: $L('请输入联系电话！')},
        {min: 6, message: $L('电话长度至少6位！')},
    ],
    nickname: [
        {required: true, message: $L('请输入昵称！')},
        {min: 2, message: $L('昵称长度至少(*)位！', 2)},
    ],
}))

function reset() {
    const info = user.info
    const userimg = String(info.userimg ?? '')
    const data = extra.value
    Object.assign(model, {
        userimg: userimg && !userimg.includes('/avatar') ? [{url: userimg, path: userimg, thumb: userimg}] : [],
        tel: String(info.tel ?? ''),
        nickname: String(info.nickname_original ?? info.nickname ?? ''),
        profession: String(info.profession ?? ''),
        birthday: data?.birthday ?? '',
        address: data?.address ?? '',
        introduction: data?.introduction ?? '',
    })
    form.value?.clearValidate()
}

async function loadExtra(force = false) {
    try {
        await extras.load(user.userId, force)
    } catch (error) {
        toastApiError(error)
    }
}

watch(() => user.info, reset)
watch(extra, reset)

onMounted(() => {
    reset()
    void loadExtra()
})

async function submit() {
    if (!await form.value?.validate()) {
        return
    }
    loading.value = true
    try {
        await editUserData({
            ...model,
            userimg: model.userimg[0]?.path ?? '',
            tel: model.tel.trim(),
            nickname: model.nickname.trim(),
        })
        toast.success($L('修改成功'))
        await refreshUserInfo().catch(toastApiError)
        await loadExtra(true)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <SettingForm :loading="loading" @submit="submit" @reset="reset">
        <DooForm ref="form" class="max-w-[560px]" :model="model" :rules="rules" @submit="submit">
            <DooFormItem :label="$L('头像')">
                <div>
                    <ImageUpload v-model="model.userimg" :width="512" :height="512" whcut="cover" />
                    <p class="mt-1.5 text-[12px] text-text-3">{{ $L('建议尺寸：(*)', '200x200') }}</p>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('邮箱')">
                <DooInput :model-value="String(user.info.email ?? '')" disabled />
            </DooFormItem>
            <DooFormItem :label="$L('电话')" prop="tel">
                <DooInput v-model="model.tel" :maxlength="20" :placeholder="$L('请输入联系电话')" />
            </DooFormItem>
            <DooFormItem :label="$L('昵称')" prop="nickname">
                <DooInput v-model="model.nickname" :maxlength="20" :placeholder="$L('请输入昵称')" />
            </DooFormItem>
            <DooFormItem :label="$L('职位/职称')">
                <DooInput v-model="model.profession" :maxlength="20" :placeholder="$L('请输入职位/职称')" />
            </DooFormItem>
            <DooFormItem :label="$L('生日')">
                <DooDatePicker v-model="model.birthday" value-format="YYYY-MM-DD" :placeholder="$L('请选择生日')" confirm />
            </DooFormItem>
            <DooFormItem :label="$L('地址')">
                <DooInput v-model="model.address" :maxlength="100" :placeholder="$L('请输入地址')" />
            </DooFormItem>
            <DooFormItem :label="$L('个人简介')">
                <DooInput
                    v-model="model.introduction"
                    type="textarea"
                    :autosize="{minRows: 2, maxRows: 8}"
                    :maxlength="500"
                    :placeholder="$L('请输入个人简介')"
                />
            </DooFormItem>
            <DooFormItem :label="$L('个性标签')">
                <UserTagsPreview :userid="user.userId" />
            </DooFormItem>
        </DooForm>
    </SettingForm>
</template>
