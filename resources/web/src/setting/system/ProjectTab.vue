<script setup lang="ts">
/**
 * 系统设置 · 项目设置：邀请项目、创建项目的权限范围与指定人员、部门负责人视角
 */
import {$L} from '@/i18n'
import type {ChoiceValue} from '@/ui/choice'
import UserSelect from '@/user/select/UserSelect.vue'
import FormTip from './FormTip.vue'
import {nextAddPermission, type ProjectAddScope, type SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})

function onAddPermission(value: ChoiceValue[]) {
    form.value.project_add_permission = nextAddPermission(form.value.project_add_permission, value as ProjectAddScope[])
}
</script>

<template>
    <DooForm :model="form">
        <DooFormItem :label="$L('邀请项目')">
            <div class="w-full">
                <DooRadioGroup v-model="form.project_invite">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.project_invite === 'open'">{{ $L('开启：项目管理员可生成链接邀请成员加入项目。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('创建项目')">
            <div class="w-full">
                <DooCheckboxGroup :model-value="form.project_add_permission" @update:model-value="onAddPermission">
                    <DooCheckbox value="all">{{ $L('所有人') }}</DooCheckbox>
                    <DooCheckbox value="departmentOwner">{{ $L('部门负责人') }}</DooCheckbox>
                    <DooCheckbox value="appoint">{{ $L('指定人员') }}</DooCheckbox>
                </DooCheckboxGroup>
                <FormTip v-if="form.project_add_permission.includes('all')">{{ $L('所有人：所有成员均可创建项目。') }}</FormTip>
                <FormTip
                    v-else
                    :title="$L('可创建项目的人员')"
                    :items="[
                        $L('系统管理员（始终可创建，不受开关限制）。'),
                        ...form.project_add_permission.includes('departmentOwner') ? [$L('部门负责人与部门管理员。')] : [],
                        ...form.project_add_permission.includes('appoint') ? [$L('下方指定的人员。')] : [],
                    ]"
                />
                <template v-if="form.project_add_permission.includes('appoint')">
                    <UserSelect v-model="form.project_add_userids" class="mt-2" :multiple-max="200" avatar-name show-disable :title="$L('请选择指定人员')" />
                    <FormTip>{{ $L('指定人员最多可选择200人') }}</FormTip>
                </template>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('部门负责人视角')">
            <div class="w-full">
                <DooRadioGroup v-model="form.department_owner_project_view">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.department_owner_project_view === 'open'">
                    {{ $L('开启后，部门负责人/部门管理员可只读查看本部门及下级部门成员参与的项目和项目内全部任务。') }}
                </FormTip>
            </div>
        </DooFormItem>
    </DooForm>
</template>
