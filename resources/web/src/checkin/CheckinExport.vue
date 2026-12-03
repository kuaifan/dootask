<script setup lang="ts">
/**
 * 导出签到数据（命令 export.checkin）：选成员（最多 100 个）、签到日期（快捷：上个月、这个月）、班次时间（快捷三档）；提交后后台打包，完成后发系统消息
 */
import {onScopeDispose, reactive, ref} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {serverNow} from '@/system/server-time'
import {dialog} from '@/ui/dialog'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'

const MAX_USERS = 100
const DATE_FORMAT = 'YYYY-MM-DD'
/** 班次快捷项（旧版第三项显示 9:30-18:30 实际填 9:30-18:00，改成一致） */
const SHIFTS: [string, string][] = [['8:30', '18:00'], ['9:00', '18:00'], ['9:30', '18:30']]

const open = ref(false)
const loading = ref(false)
const form = reactive({
    userid: [] as SelectKey[],
    date: [] as string[],
    time: [] as string[],
})

onScopeDispose(registerCommand('export.checkin', () => {
    open.value = true
}))

function monthRange(offset: number) {
    const month = serverNow().add(offset, 'month')
    form.date = [month.startOf('month').format(DATE_FORMAT), month.endOf('month').format(DATE_FORMAT)]
}

function onDate(value: unknown) {
    form.date = Array.isArray(value) ? value.map(String) : []
}

function onTime(value: string | string[]) {
    form.time = Array.isArray(value) ? value : []
}

async function submit() {
    if (loading.value) {
        return
    }
    loading.value = true
    try {
        await get('system/checkin/export', form)
        open.value = false
        void dialog.success($L('正在打包，请留意系统消息。'))
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('导出签到数据')">
        <DooForm>
            <DooFormItem :label="$L('导出成员')">
                <UserSelect v-model="form.userid" :multiple-max="MAX_USERS" avatar-name show-disable :title="$L('请选择成员')" />
                <div class="py-[5px] leading-[22px] text-text-3">{{ $L('每次最多选择导出(*)个成员', MAX_USERS) }}</div>
            </DooFormItem>
            <DooFormItem :label="$L('签到日期')">
                <DooDatePicker
                    :model-value="form.date"
                    type="daterange"
                    format="YYYY/MM/DD"
                    :value-format="DATE_FORMAT"
                    :placeholder="$L('请选择签到日期')"
                    @update:model-value="onDate"
                />
                <div class="py-[5px] leading-[22px] text-text-3">
                    <span class="mr-1">{{ $L('快捷选择') }}:</span>
                    <button type="button" class="mr-1 cursor-pointer text-info" @click="monthRange(-1)">{{ $L('上个月') }}</button>
                    <button type="button" class="cursor-pointer text-info" @click="monthRange(0)">{{ $L('这个月') }}</button>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('班次时间')">
                <DooTimePicker :model-value="form.time" type="timerange" :placeholder="$L('请选择班次时间')" @update:model-value="onTime" />
                <div class="py-[5px] leading-[22px] text-text-3">
                    <span class="mr-1">{{ $L('快捷选择') }}:</span>
                    <button
                        v-for="shift in SHIFTS"
                        :key="shift.join()"
                        type="button"
                        class="mr-1 cursor-pointer text-info last:mr-0"
                        @click="form.time = [...shift]"
                    >
                        {{ shift.join('-') }}
                    </button>
                </div>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('导出') }}</DooButton>
        </template>
    </DooModal>
</template>
