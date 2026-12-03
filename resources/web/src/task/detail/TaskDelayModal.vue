<script setup lang="ts">
/**
 * 任务延期（450 宽）：延期时长（小时 / 天，带快捷项：今天下班前、明天下班前、1 / 2 / 3 / 5 天）+ 必填备注
 * - 确定后按原结束时间往后推，备注作为改时间备注；上次用的时长和单位记在 IDB，下次打开带出
 *
 * delay.value.open(task)
 */
import {computed, reactive, ref, useTemplateRef} from 'vue'
import {$L} from '@/i18n'
import {idbGet, idbSet} from '@/storage/idb'
import {useSystemStore} from '@/system/settings'
import {serverNow} from '@/system/server-time'
import type DooForm from '@/ui/DooForm.vue'
import type {FormRules} from '@/ui/form'
import {DEFAULT_WORK_TIME} from '../times'
import type {Task} from '../types'
import {delayEnd, delayQuicks, type DelayType} from './edit'
import {useTimesEdit} from './times-edit'

declare module '@/storage/idb' {
    interface IdbSchema {
        delayTaskForm: {type: DelayType, time: number}
    }
}

const system = useSystemStore()
const editTimes = useTimesEdit()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')

const visible = ref(false)
const task = ref<Task>()
const data = reactive({type: 'hour' as DelayType, time: '24', remark: ''})

const rules: FormRules = {
    time: [
        {required: true, message: $L('请输入时长'), trigger: 'blur'},
        {pattern: /^\d+(\.\d+)?$/, message: $L('请输入时长'), trigger: 'blur'},
    ],
    remark: [{required: true, message: $L('请输入备注'), trigger: 'blur'}],
}

const quicks = computed(() => {
    if (!task.value?.end_at) {
        return []
    }
    const offTime = (system.settings.task_default_time ?? DEFAULT_WORK_TIME)[1] ?? DEFAULT_WORK_TIME[1]
    return delayQuicks(task.value.end_at, offTime, serverNow())
})

async function open(target: Task) {
    task.value = target
    const saved = await idbGet('delayTaskForm')
    Object.assign(data, {type: saved?.type ?? 'hour', time: String(saved?.time ?? 24)})
    form.value?.clearValidate()
    visible.value = true
}

function quick(time: number, type: DelayType) {
    Object.assign(data, {time: String(time), type})
}

async function submit() {
    const current = task.value
    if (!current?.end_at || !await form.value?.validate()) {
        return
    }
    const time = Number(data.time)
    const end = delayEnd(current.end_at, data.type, time)
    void editTimes(current, [current.start_at ?? '', end], {desc: data.remark})
    void idbSet('delayTaskForm', {type: data.type, time})
    data.remark = ''
    visible.value = false
}

defineExpose({open})
</script>

<template>
    <DooModal v-model:open="visible" :title="$L('任务延期')" :width="450">
        <DooForm ref="form" :model="data" :rules="rules" @submit="submit">
            <DooFormItem prop="time" :label="$L('延期时长')">
                <DooInput v-model="data.time" type="number" :placeholder="$L('请输入时长')">
                    <template #append>
                        <DooSelect v-model="data.type" class="w-20">
                            <DooOption value="hour" :label="$L('小时')" />
                            <DooOption value="day" :label="$L('[day_unit].天')" />
                        </DooSelect>
                    </template>
                </DooInput>
                <div class="mt-1 flex flex-wrap gap-x-2 text-[12px] leading-5 text-text-3">
                    <span>{{ $L('快捷选择') }}:</span>
                    <em
                        v-for="(item, index) in quicks"
                        :key="index"
                        class="cursor-pointer text-primary not-italic hover:text-primary-hover"
                        @click="quick(item.time, item.type)"
                    >{{ item.days ? $L('(*)天', item.days) : $L(item.name ?? '') }}</em>
                </div>
            </DooFormItem>
            <DooFormItem prop="remark" :label="$L('延期备注')">
                <DooInput v-model="data.remark" type="textarea" :placeholder="$L('请输入修改备注')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="visible = false">{{ $L('关闭') }}</DooButton>
            <DooButton type="primary" @click="submit">{{ $L('确定') }}</DooButton>
        </template>
    </DooModal>
</template>
