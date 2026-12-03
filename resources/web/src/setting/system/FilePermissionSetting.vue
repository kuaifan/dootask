<script setup lang="ts">
/**
 * 系统设置 · 文件与存储的打包权限与 WebDAV：有同路径文件时不能启用 WebDAV，可打开冲突列表处理
 * 进来时自己取数据；save / reset 由设置页在提交、重置时调用
 */
import {onMounted, ref} from 'vue'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import UserSelect from '@/user/select/UserSelect.vue'
import DavConflictModal from './DavConflictModal.vue'
import FormTip from './FormTip.vue'
import SectionTitle from './SectionTitle.vue'
import {fetchFileSetting, type FileSettingForm, type FileSettingResult, saveFileSetting} from './system-setting'

const form = ref<FileSettingForm | null>(null)
const conflicts = ref(0)
const conflictOpen = ref(false)
let backup: FileSettingForm | null = null

function apply(result: FileSettingResult) {
    backup = result.form
    conflicts.value = result.conflicts
    reset()
}

function reset() {
    form.value = backup && structuredClone(backup)
}

async function save() {
    if (form.value) {
        apply(await saveFileSetting(form.value))
    }
}

onMounted(() => {
    fetchFileSetting().then(apply).catch(toastApiError)
})

defineExpose({save, reset})
</script>

<template>
    <div v-if="form">
        <SectionTitle>{{ $L('权限设置') }}</SectionTitle>
        <DooForm :model="form">
            <DooFormItem :label="$L('打包权限')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.permission_pack_type">
                        <DooRadio value="all">{{ $L('允许所有人') }}</DooRadio>
                        <DooRadio value="admin">{{ $L('仅限管理员') }}</DooRadio>
                        <DooRadio value="appointAllow">{{ $L('指定允许') }}</DooRadio>
                        <DooRadio value="appointProhibit">{{ $L('指定禁止') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip v-if="form.permission_pack_type === 'all'">{{ $L('允许系统所有人员使用文件打包下载功能') }}</FormTip>
                    <FormTip v-else-if="form.permission_pack_type === 'admin'">{{ $L('仅限管理员使用文件打包下载功能') }}</FormTip>
                    <FormTip v-else-if="form.permission_pack_type === 'appointAllow'">{{ $L('指定允许的人员使用文件打包下载功能') }}</FormTip>
                    <FormTip v-else>{{ $L('指定禁止的人员使用文件打包下载功能') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem v-if="form.permission_pack_type === 'appointAllow' || form.permission_pack_type === 'appointProhibit'" :label="$L('指定人员')">
                <div class="w-full">
                    <UserSelect v-model="form.permission_pack_userids" :multiple-max="200" avatar-name show-disable :title="$L('请选择指定人员')" />
                    <FormTip>{{ $L('指定人员最多可选择200人') }}</FormTip>
                </div>
            </DooFormItem>
        </DooForm>

        <SectionTitle>WebDAV</SectionTitle>
        <DooAlert v-if="conflicts > 0" class="mb-5 max-w-[640px]" type="danger" show-icon>
            {{ $L('发现(*)组同路径文件，处理后才能启用 WebDAV', conflicts) }}
            <template #desc>
                <DooButton class="mt-2" @click="conflictOpen = true">{{ $L('查看冲突文件') }}</DooButton>
            </template>
        </DooAlert>
        <DooForm :model="form">
            <DooFormItem :label="$L('启用 WebDAV')">
                <DooSwitch v-model="form.webdav_enabled" true-value="open" false-value="close" :disabled="conflicts > 0 && form.webdav_enabled !== 'open'" />
            </DooFormItem>
            <template v-if="form.webdav_enabled === 'open'">
                <DooFormItem :label="$L('允许范围')">
                    <DooRadioGroup v-model="form.webdav_permission_type">
                        <DooRadio value="all">{{ $L('所有人') }}</DooRadio>
                        <DooRadio value="appoint">{{ $L('指定成员') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <DooFormItem v-if="form.webdav_permission_type === 'appoint'" :label="$L('指定人员')">
                    <UserSelect v-model="form.webdav_permission_userids" :multiple-max="200" avatar-name show-disable :title="$L('请选择指定人员')" />
                </DooFormItem>
                <DooFormItem :label="$L('每人应用密码上限')">
                    <DooInputNumber v-model="form.webdav_max_credentials" class="w-40" :min="1" :max="20" :precision="0" />
                </DooFormItem>
                <DooFormItem :label="$L('默认有效期')">
                    <DooInputNumber v-model="form.webdav_default_expire_days" class="w-40" :min="1" :max="365" :precision="0">
                        <template #append>{{ $L('[day_unit].天') }}</template>
                    </DooInputNumber>
                </DooFormItem>
                <DooFormItem :label="$L('最长有效期')">
                    <div class="w-full">
                        <DooInputNumber v-model="form.webdav_max_expire_days" class="w-40" :min="1" :max="3650" :precision="0">
                            <template #append>{{ $L('[day_unit].天') }}</template>
                        </DooInputNumber>
                        <FormTip>{{ $L('用户可在文件页面右上角的更多菜单中管理 WebDAV 应用密码') }}</FormTip>
                    </div>
                </DooFormItem>
            </template>
        </DooForm>
        <DavConflictModal v-model:open="conflictOpen" v-model:total="conflicts" />
    </div>
</template>
