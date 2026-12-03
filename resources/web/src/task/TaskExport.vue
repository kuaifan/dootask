<script setup lang="ts">
/**
 * 导出任务统计（命令 export.task，管理员）：选成员（最多 100 个）、日期范围（可快捷选上个月 / 这个月）、按任务时间或创建时间；提交后后台打包，完成后发系统消息
 * 导出超期任务（命令 export.overdue）：确认后后台打包
 */
import {onScopeDispose, reactive, ref} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {serverNow} from '@/system/server-time'
import {dialog} from '@/ui/dialog'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'

const MAX_USERS = 100
const DATE_FORMAT = 'YYYY-MM-DD'

const open = ref(false)
const loading = ref(false)
const form = reactive({
    userid: [] as SelectKey[],
    time: [] as string[],
    type: 'taskTime' as 'taskTime' | 'createdTime',
})

onScopeDispose(registerCommand('export.task', () => {
    open.value = true
}))
onScopeDispose(registerCommand('export.overdue', () => {
    void dialog.confirm({
        title: $L('导出任务'),
        content: $L('你确定要导出所有超期任务吗？'),
        onOk: async () => {
            await get('project/task/exportoverdue')
            void dialog.success($L('正在打包，请留意系统消息。'))
        },
    })
}))

function monthRange(offset: number) {
    const month = serverNow().add(offset, 'month')
    form.time = [month.startOf('month').format(DATE_FORMAT), month.endOf('month').format(DATE_FORMAT)]
}

function onTime(value: unknown) {
    form.time = Array.isArray(value) ? value.map(String) : []
}

async function submit() {
    if (loading.value) {
        return
    }
    loading.value = true
    try {
        await post('project/task/export', form)
        open.value = false
        dialog.success($L('正在打包，请留意系统消息。'))
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('导出任务统计')">
        <DooForm>
            <DooFormItem :label="$L('导出成员')">
                <UserSelect v-model="form.userid" :multiple-max="MAX_USERS" avatar-name show-disable :title="$L('请选择成员')" />
                <div class="py-[5px] leading-[22px] text-text-3">{{ $L('每次最多选择导出(*)个成员', MAX_USERS) }}</div>
            </DooFormItem>
            <DooFormItem :label="$L('时间范围')">
                <DooDatePicker
                    :model-value="form.time"
                    type="daterange"
                    format="YYYY/MM/DD"
                    :value-format="DATE_FORMAT"
                    :placeholder="$L('请选择时间')"
                    @update:model-value="onTime"
                />
                <div class="py-[5px] leading-[22px] text-text-3">
                    <span class="mr-1">{{ $L('快捷选择') }}:</span>
                    <button type="button" class="mr-1 cursor-pointer text-info" @click="monthRange(-1)">{{ $L('上个月') }}</button>
                    <button type="button" class="cursor-pointer text-info" @click="monthRange(0)">{{ $L('这个月') }}</button>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('导出时间类型')">
                <DooRadioGroup v-model="form.type">
                    <DooRadio value="taskTime">{{ $L('任务时间') }}</DooRadio>
                    <DooRadio value="createdTime">{{ $L('创建时间') }}</DooRadio>
                </DooRadioGroup>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('导出') }}</DooButton>
        </template>
    </DooModal>
</template>
