<script setup lang="ts">
/**
 * 项目设置里的「AI 员工」：选一个员工放进项目、开关四项职责；显示开启人和暂停原因
 * - 改动随项目设置一起保存（见 ProjectSettingDrawer），保存的人成为开启人
 */
import {$L} from '@/i18n'
import {computed} from 'vue'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import {DUTY_KEYS, employeeChoices, type DutyKey, type ProjectEmployeeDetail, type ProjectEmployeeForm} from './ai-employee'

const {detail} = defineProps<{
    detail: ProjectEmployeeDetail
}>()

const form = defineModel<ProjectEmployeeForm>({required: true})

const user = useUserStore()
const choices = computed(() => employeeChoices(detail))

const DUTIES: Record<DutyKey, {title: string, hint: string}> = {
    weekly_report: {title: $L('项目周报'), hint: $L('每周一 9:00 在项目群里总结上周进展；一周没有动静不发。')},
    risk_check: {title: $L('风险巡检'), hint: $L('工作日 9:30 找出逾期、没负责人、长期没更新的任务，附上一键处理；没有风险不发。')},
    task_complete: {title: $L('新任务补全'), hint: $L('新建任务后，在任务讨论区给出描述、子任务、负责人等建议。')},
    answer: {title: $L('群里有问必答'), hint: $L('项目群里的问题 10 分钟没人回时由员工回答，答不了不发；每天最多 10 条。')},
}

const enablerText = computed(() => {
    const enabler = detail.enabler
    if (!form.value.employee_userid) {
        return ''
    }
    if (!enabler || enabler.userid === user.userId) {
        return $L('职责用你的身份和权限运行。')
    }
    return $L('由(*)开启，职责用 TA 的身份和权限运行；保存后改由你开启。', enabler.nickname)
})

const hint = computed(() => {
    if (!choices.value.length) {
        return $L('还没有能放进项目的员工，请联系管理员在「应用 → AI → 员工」里开启。')
    }
    return form.value.employee_userid
        ? $L('放进项目的员工会加入项目群，按下面的职责工作，结果项目成员都看得见。')
        : $L('选一个员工放进项目，它可以写项目周报、巡检风险、补全新任务、回答群里的问题。')
})

function setDuty(key: DutyKey, value: unknown) {
    form.value = {...form.value, duties: {...form.value.duties, [key]: !!value}}
}
</script>

<template>
    <DooFormItem :label="$L('AI 员工')">
        <DooSelect v-model="form.employee_userid" class="w-full max-w-80">
            <template v-if="form.employee_userid" #prefix>
                <UserAvatar :userid="form.employee_userid" :size="20" :dot="false" />
            </template>
            <DooOption :value="0" :label="$L('不放员工')" />
            <DooOption v-for="item in choices" :key="item.userid" :value="item.userid" :label="item.name">
                <span class="flex w-full min-w-0 items-center gap-2">
                    <UserAvatar :userid="item.userid" :size="20" :dot="false" />
                    <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
                </span>
            </DooOption>
        </DooSelect>
        <div class="py-[5px] leading-5.5 break-all text-text-3">
            {{ hint }}
        </div>
        <template v-if="form.employee_userid">
            <div v-if="detail.paused" class="py-[5px] leading-5.5 break-all text-warning-text">{{ detail.paused }}</div>
            <div v-else-if="!detail.proactive_enabled" class="py-[5px] leading-5.5 break-all text-warning-text">{{ $L('管理员已关闭 AI 主动消息，这些职责暂不运行。') }}</div>
            <div class="mt-2 flex flex-col gap-3">
                <label v-for="key in DUTY_KEYS" :key="key" class="flex cursor-pointer items-start gap-3">
                    <DooSwitch class="mt-0.5" :model-value="form.duties[key]" @update:model-value="value => setDuty(key, value)" />
                    <span class="min-w-0 flex-1">
                        <span class="block leading-6 text-text-1">{{ DUTIES[key].title }}</span>
                        <span class="block leading-5.5 text-text-3">{{ DUTIES[key].hint }}</span>
                    </span>
                </label>
            </div>
            <div class="pt-3 leading-5.5 break-all text-text-3">{{ enablerText }}</div>
        </template>
    </DooFormItem>
</template>
