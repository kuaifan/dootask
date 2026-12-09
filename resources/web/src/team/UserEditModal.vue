<script setup lang="ts">
/**
 * 编辑用户信息：昵称、电话、职位、邮箱（LDAP 用户不可改）、新密码、所属部门、个人简介、个性标签
 * 签到模式多人脸图片和 MAC 地址列表
 */
import {computed, ref, watch} from 'vue'
import {Plus, X} from 'lucide-vue-next'
import {alertApiError, toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import FormTip from '@/setting/system/FormTip.vue'
import {toast} from '@/ui/toast'
import ImageUpload from '@/upload/ImageUpload.vue'
import {useUserExtraStore} from '@/user/extra'
import UserTagsPreview from '@/user/UserTagsPreview.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import {addMac, hasIdentity, managedDepartmentIds, removeMac, saveTeamUser, type TeamDepartmentNode, type TeamUser, type UserEditForm, userEditForm} from './team'

const {user, departments, checkinMode = false} = defineProps<{
    user: TeamUser | null
    departments: TeamDepartmentNode[]
    checkinMode?: boolean
}>()

const emit = defineEmits<{
    saved: []
}>()

const open = defineModel<boolean>('open', {default: false})
const extras = useUserExtraStore()
const form = ref<UserEditForm | null>(null)
/** 载入时的简介；没载入成功为 null（保存时不提交简介） */
const introduction = ref<string | null>(null)
const loading = ref(false)

const ldap = computed(() => !!user && hasIdentity(user, 'ldap'))
const lockedDepartmentIds = computed(() => user ? managedDepartmentIds(user.userid, departments) : [])

watch(open, async value => {
    if (!value || !user) {
        return
    }
    form.value = userEditForm(user)
    introduction.value = null
    try {
        const extra = await extras.load(user.userid, true)
        introduction.value = extra.introduction ?? ''
        if (form.value) {
            form.value.introduction = introduction.value
        }
    } catch (error) {
        toastApiError(error)
    }
})

async function submit() {
    if (!user || !form.value) {
        return
    }
    loading.value = true
    try {
        await saveTeamUser(user, form.value, introduction.value, checkinMode)
        toast.success($L('保存成功'))
        open.value = false
        emit('saved')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('编辑用户信息')" :width="560">
        <template v-if="user && form">
            <DooAlert type="warning" class="mb-5">{{ $L('正在编辑帐号【ID:(*), (*)】的信息。', user.userid, user.nickname) }}</DooAlert>
            <DooForm :model="form" @submit="submit">
                <DooFormItem :label="$L('昵称')">
                    <DooInput v-model="form.nickname" :maxlength="20" :placeholder="$L('请输入昵称')" />
                </DooFormItem>
                <DooFormItem :label="$L('电话')">
                    <DooInput v-model="form.tel" :placeholder="$L('请输入电话号码')" />
                </DooFormItem>
                <DooFormItem :label="$L('职位')">
                    <DooInput v-model="form.profession" :maxlength="20" :placeholder="$L('请输入职位/职称')" />
                </DooFormItem>
                <DooFormItem :label="$L('邮箱')">
                    <div class="w-full">
                        <DooInput v-model="form.email" :disabled="ldap" :placeholder="$L('请输入邮箱地址')" />
                        <FormTip v-if="ldap">{{ $L('LDAP 用户禁止修改邮箱') }}</FormTip>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('新密码')">
                    <div class="w-full">
                        <DooInput v-model="form.password" type="password" :placeholder="$L('留空则不修改密码')" />
                        <DooCheckbox v-if="form.password" v-model="form.changepass" class="mt-2">{{ $L('员工下次登录需修改密码') }}</DooCheckbox>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('所属部门')">
                    <div class="w-full">
                        <DepartmentSelect v-model="form.department" :departments="departments" :locked-ids="lockedDepartmentIds" />
                        <FormTip v-if="lockedDepartmentIds.length > 0">{{ $L('负责或管理的部门需先在部门设置中移除管理身份后才可退出') }}</FormTip>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('个人简介')">
                    <DooInput
                        v-model="form.introduction"
                        type="textarea"
                        :autosize="{minRows: 2, maxRows: 6}"
                        :maxlength="500"
                        :disabled="introduction === null"
                        :placeholder="$L('请输入个人简介')"
                    />
                </DooFormItem>
                <DooFormItem :label="$L('个性标签')">
                    <UserTagsPreview :userid="user.userid" />
                </DooFormItem>
                <template v-if="checkinMode">
                    <DooFormItem :label="$L('人脸图片')">
                        <div>
                            <ImageUpload v-model="form.faceimg" :width="512" :height="512" whcut="cover" />
                            <FormTip>{{ $L('建议尺寸：(*)', '500x500') }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('MAC地址')">
                        <div class="w-full space-y-2">
                            <div class="flex gap-2 text-[13px] text-text-3">
                                <span class="flex-1">{{ $L('设备MAC地址') }}</span>
                                <span class="flex-1">{{ $L('备注') }}</span>
                                <span class="w-7 shrink-0" />
                            </div>
                            <div v-for="(item, index) in form.checkin_macs" :key="index" class="flex items-center gap-2">
                                <DooInput v-model="item.mac" class="flex-1" :maxlength="20" :placeholder="$L('请输入设备MAC地址')" />
                                <DooInput v-model="item.remark" class="flex-1" :maxlength="100" :placeholder="$L('备注')" />
                                <button
                                    type="button"
                                    class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded text-text-3 hover:bg-fill-hover"
                                    @click="form.checkin_macs = removeMac(form.checkin_macs, index)"
                                >
                                    <DooIcon :icon="X" />
                                </button>
                            </div>
                            <DooButton :icon="Plus" @click="form.checkin_macs = addMac(form.checkin_macs)">{{ $L('添加设备') }}</DooButton>
                        </div>
                    </DooFormItem>
                </template>
            </DooForm>
        </template>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
