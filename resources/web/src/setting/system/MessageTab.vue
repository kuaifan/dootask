<script setup lang="ts">
/**
 * 系统设置 · 消息设置：全员群、私聊 / 群聊禁言、聊天资料、匿名消息、待办设置权限、端到端加密、撤回 / 修改时限
 */
import {$L} from '@/i18n'
import FormTip from './FormTip.vue'
import type {SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})

const GROUP_MUTE_TIPS = [
    $L('除管理员外禁止个人群组聊天发言。'),
    $L('注意，仅禁止个人群组，其他类型的群组不禁止，比如：部门群聊、项目群聊等系统群聊。'),
]
</script>

<template>
    <DooForm :model="form">
        <DooFormItem :label="$L('自动进入全员群')">
            <div class="w-full">
                <DooRadioGroup v-model="form.all_group_autoin">
                    <DooRadio value="yes">{{ $L('自动') }}</DooRadio>
                    <DooRadio value="no">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.all_group_autoin === 'yes'">{{ $L('自动：注册成功后自动进入全员群。') }}</FormTip>
                <FormTip v-else>{{ $L('关闭：其他成员通过@邀请进入。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('全员群组禁言')">
            <div class="w-full">
                <DooRadioGroup v-model="form.all_group_mute">
                    <DooRadio value="open">{{ $L('开放') }}</DooRadio>
                    <DooRadio value="close">{{ $L('禁言') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.all_group_mute === 'open'">{{ $L('开放：所有人都可以在全员群组发言。') }}</FormTip>
                <FormTip v-else>{{ $L('禁言：除管理员外所有人都禁止在全员群组发言。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('私聊禁言')">
            <div class="w-full">
                <DooRadioGroup v-model="form.user_private_chat_mute">
                    <DooRadio value="open">{{ $L('开放') }}</DooRadio>
                    <DooRadio value="close">{{ $L('禁言') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.user_private_chat_mute === 'open'">{{ $L('开放：所有人都可以相互发起个人聊天。') }}</FormTip>
                <FormTip v-else>{{ $L('禁言：除管理员外所有人都禁止发起个人聊天。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('群聊禁言')">
            <div class="w-full">
                <DooRadioGroup v-model="form.user_group_chat_mute">
                    <DooRadio value="open">{{ $L('开放') }}</DooRadio>
                    <DooRadio value="close">{{ $L('禁言') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.user_group_chat_mute === 'open'">{{ $L('开放：允许个人群组聊天发言。') }}</FormTip>
                <FormTip v-else :items="GROUP_MUTE_TIPS" />
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('聊天资料')">
            <div class="w-full">
                <DooRadioGroup v-model="form.chat_information">
                    <DooRadio value="optional">{{ $L('可选') }}</DooRadio>
                    <DooRadio value="required">{{ $L('必填') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.chat_information === 'required'">{{ $L('必填：发送聊天内容前必须设置昵称、电话。') }}</FormTip>
                <FormTip v-else>{{ $L('如果必填，发送聊天前必须设置昵称、电话。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('匿名消息')">
            <div class="w-full">
                <DooRadioGroup v-model="form.anon_message">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.anon_message === 'open'">{{ $L('允许匿名发送消息给其他成员。') }}</FormTip>
                <FormTip v-else>{{ $L('禁止匿名发送消息。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('待办设置权限')">
            <div class="w-full">
                <DooRadioGroup v-model="form.todo_set_permission">
                    <DooRadio value="open">{{ $L('允许') }}</DooRadio>
                    <DooRadio value="close">{{ $L('禁止') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.todo_set_permission === 'open'">{{ $L('允许：所有成员可设置/取消他人待办。') }}</FormTip>
                <FormTip v-else>{{ $L('禁止：仅本人、系统管理员、群主（含群管理员）、项目负责人（含项目管理员）、任务负责人可设置/取消待办。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('端到端加密')">
            <div class="w-full">
                <DooRadioGroup v-model="form.e2e_message">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
                <FormTip v-if="form.e2e_message === 'open'">{{ $L('使用端到端加密传输数据。') }}</FormTip>
                <FormTip v-else>{{ $L('关闭端到端加密传输数据。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('撤回消息限制')">
            <div class="w-full">
                <DooInputNumber v-model="form.msg_rev_limit" class="w-56" :min="0" :precision="0" :placeholder="$L('默认不限制')">
                    <template #append>{{ $L('分钟') }}</template>
                </DooInputNumber>
                <FormTip>{{ $L('消息发出后的可撤回时长。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('修改消息限制')">
            <div class="w-full">
                <DooInputNumber v-model="form.msg_edit_limit" class="w-56" :min="0" :precision="0" :placeholder="$L('默认不限制')">
                    <template #append>{{ $L('分钟') }}</template>
                </DooInputNumber>
                <FormTip>{{ $L('消息发出后的可修改时长。') }}</FormTip>
            </div>
        </DooFormItem>
    </DooForm>
</template>
