<script setup lang="ts">
/**
 * 系统设置 · 任务设置：自动归档、可见性选项、默认时间、未领任务提醒、个人任务上限，以及流转设置
 */
import {$L} from '@/i18n'
import FormTip from './FormTip.vue'
import SectionTitle from './SectionTitle.vue'
import type {SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})
</script>

<template>
    <div>
        <DooForm :model="form">
            <DooFormItem :label="$L('自动归档')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.auto_archived">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip>{{ $L('任务完成后自动归档。') }}</FormTip>
                    <template v-if="form.auto_archived === 'open'">
                        <DooInputNumber v-model="form.archived_day" class="mt-2 w-40" :min="1" :max="100" :precision="0">
                            <template #append>{{ $L('[day_unit].天') }}</template>
                        </DooInputNumber>
                        <FormTip>{{ $L('任务完成(*)天后自动归档。', form.archived_day ?? 'n') }}</FormTip>
                    </template>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('可见性选项')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.task_visible">
                        <DooRadio value="open">{{ $L('保持') }}</DooRadio>
                        <DooRadio value="close">{{ $L('自动') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip v-if="form.task_visible === 'open'">{{ $L('保持：任务详情页可见性选项保持显示。') }}</FormTip>
                    <FormTip v-else>{{ $L('自动：默认值情况下显示在合并项目，设置时保持显示。') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('任务默认时间')">
                <div class="w-full">
                    <DooTimePicker v-model="form.task_default_time" type="timerange" :placeholder="$L('请选择默认时间')" />
                    <FormTip>{{ $L('添加任务计划时间默认时分。') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('未领任务提醒')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.unclaimed_task_reminder">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip>{{ $L('开启后每天按设定的提醒时间在项目群聊中发送未领取任务通知。') }}</FormTip>
                    <DooTimePicker
                        v-if="form.unclaimed_task_reminder === 'open'"
                        v-model="form.unclaimed_task_reminder_time"
                        class="mt-2"
                        :placeholder="$L('请选择提醒时间')"
                    />
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('个人任务上限')">
                <div class="w-full">
                    <DooInputNumber v-model="form.task_user_limit" class="w-40" :min="1" :max="2000" :precision="0">
                        <template #append>{{ $L('[task_unit].个') }}</template>
                    </DooInputNumber>
                    <FormTip>{{ $L('负责人或协助人的未完成任务数量上限，最大2000。') }}</FormTip>
                </div>
            </DooFormItem>
        </DooForm>

        <SectionTitle>{{ $L('流转设置') }}</SectionTitle>
        <DooForm :model="form">
            <DooFormItem :label="$L('任务流转')">
                <DooRadioGroup v-model="form.project_task_handoff">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
            </DooFormItem>
            <template v-if="form.project_task_handoff === 'open'">
                <DooFormItem :label="$L('部门视角指派权限')">
                    <DooRadioGroup v-model="form.project_task_handoff_role">
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        <DooRadio value="owner">{{ $L('仅部门负责人') }}</DooRadio>
                        <DooRadio value="managers">{{ $L('部门负责人及部门管理员') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <DooFormItem :label="$L('可指派人员范围')">
                    <DooRadioGroup v-model="form.project_task_handoff_candidates">
                        <DooRadio value="department">{{ $L('管理部门范围内的项目成员') }}</DooRadio>
                        <DooRadio value="project">{{ $L('项目内全部成员') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <DooFormItem :label="$L('原负责人调整范围')">
                    <DooRadioGroup v-model="form.project_task_handoff_adjust">
                        <DooRadio value="department">{{ $L('仅调整管理范围内负责人') }}</DooRadio>
                        <DooRadio value="all">{{ $L('允许调整全部负责人') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <DooFormItem :label="$L('指派留言要求')">
                    <DooRadioGroup v-model="form.project_task_handoff_note">
                        <DooRadio value="optional">{{ $L('选填') }}</DooRadio>
                        <DooRadio value="required">{{ $L('必填') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
            </template>
        </DooForm>
    </div>
</template>
