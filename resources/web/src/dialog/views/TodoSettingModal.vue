<script setup lang="ts">
/**
 * 设置待办：对象（当前会话所有成员 / 指定成员 / 快速勾选）+ 提醒时间，确定后 dialog/msg/todo
 * - 快速勾选：自己、单聊对方（不是机器人时）、文本消息里 @ 到的人；勾了就按勾选的人设待办
 * - 选"指定成员"时把已勾的人带过去并直接打开选择会员；没选人不能提交
 * - 提醒时间按服务器时区算：1 小时后、今晚 20:00（已过则明天）、明早 9:00、自定义
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {dayjs} from '@/utils/dayjs'
import {presetRemindAt, submitTodo, todoQuickUsers} from '../todo'
import type {DialogMessage} from '../types'

type Target = 'all' | 'user' | 'quick'
type RemindPreset = 'none' | '1h' | 'tonight' | 'tomorrow' | 'custom'

const {message} = defineProps<{
    message: DialogMessage | null
}>()

const open = defineModel<boolean>('open', {default: false})

const FORMAT = 'YYYY-MM-DD HH:mm:ss'

const user = useUserStore()
const userSelect = useTemplateRef<InstanceType<typeof UserSelect>>('userSelect')

const target = ref<Target>('all')
const quick = ref<number[]>([])
const userids = ref<SelectKey[]>([])
const preset = ref<RemindPreset>('none')
const custom = ref('')
const loading = ref(false)

/** 快速勾选的人：自己、单聊对方、@ 到的人 */
const quickList = computed(() => message ? todoQuickUsers(message, user.userId) : [])

const presets = computed<{value: RemindPreset, label: string}[]>(() => [
    {value: 'none', label: $L('不提醒')},
    {value: '1h', label: $L('1 小时后')},
    {value: 'tonight', label: $L('今晚 20:00')},
    {value: 'tomorrow', label: $L('明早 9:00')},
    {value: 'custom', label: $L('自定义')},
])

watch(open, show => {
    if (show) {
        target.value = 'all'
        quick.value = []
        userids.value = []
        preset.value = 'none'
        custom.value = ''
    }
})

function onTarget(value: string | number | undefined) {
    target.value = value === 'user' ? 'user' : 'all'
    if (target.value === 'user') {
        if (userids.value.length === 0) {
            userids.value = [...quick.value]
        }
        void nextTick(() => userSelect.value?.open())
    }
    quick.value = []
}

function onQuick(value: (string | number)[]) {
    quick.value = value.map(Number)
    target.value = quick.value.length > 0 ? 'quick' : 'all'
}

function remindAt(): string {
    switch (preset.value) {
        case 'none':
            return ''
        case 'custom':
            // 选择器里的值就是服务器时区的时间（和任务计划时间一样，不换算）
            return custom.value ? dayjs(custom.value).second(0).format(FORMAT) : ''
        default:
            return presetRemindAt(preset.value)
    }
}

async function submit() {
    if (!message || loading.value) {
        return
    }
    const picked = userids.value.filter((key): key is number => !isGroupKey(key))
    if (target.value === 'user' && picked.length === 0) {
        toast.warning($L('选择指定成员'))
        return
    }
    loading.value = true
    try {
        const msg = await submitTodo({
            msg_id: message.id,
            type: target.value === 'all' ? 'all' : 'user',
            userids: target.value === 'quick' ? quick.value : target.value === 'user' ? picked : [],
            remind_at: remindAt(),
        })
        if (msg !== null) {
            toast.success(msg)
            open.value = false
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('设置待办')">
        <DooForm v-if="message">
            <DooFormItem :label="$L('当前会话')">
                <div class="flex flex-col items-start gap-1">
                    <DooRadioGroup :model-value="target === 'quick' ? undefined : target" @update:model-value="onTarget">
                        <DooRadio value="all">{{ $L('所有成员') }}</DooRadio>
                        <DooRadio value="user">{{ $L('指定成员') }}</DooRadio>
                    </DooRadioGroup>
                    <DooCheckboxGroup :model-value="quick" @update:model-value="onQuick">
                        <DooCheckbox v-for="userid in quickList" :key="userid" :value="userid">
                            <span class="flex min-w-0 items-center gap-1.5">
                                <UserAvatar :userid="userid" :size="20" :dot="false" />
                                <UserName :userid="userid" class="truncate" />
                                <DooTag v-if="userid === user.userId" size="small">{{ $L('自己') }}</DooTag>
                            </span>
                        </DooCheckbox>
                    </DooCheckboxGroup>
                </div>
            </DooFormItem>
            <DooFormItem v-if="target === 'user'" :label="$L('指定成员')">
                <UserSelect ref="userSelect" v-model="userids" :dialog-id="message.dialog_id" :title="$L('选择指定成员')" />
            </DooFormItem>
            <DooFormItem :label="$L('提醒时间')">
                <DooRadioGroup v-model="preset">
                    <DooRadio v-for="item in presets" :key="item.value" :value="item.value">{{ item.label }}</DooRadio>
                </DooRadioGroup>
                <DooDatePicker
                    v-if="preset === 'custom'"
                    v-model="custom"
                    type="datetime"
                    format="YYYY-MM-DD HH:mm"
                    value-format="YYYY-MM-DD HH:mm:ss"
                    :placeholder="$L('请选择提醒时间')"
                    class="mt-2 max-w-50"
                />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('确定') }}</DooButton>
        </template>
    </DooModal>
</template>
