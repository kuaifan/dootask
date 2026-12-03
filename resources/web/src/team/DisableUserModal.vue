<script setup lang="ts">
/**
 * 操作离职：离职时间（快捷 12:00 / 17:00 / 18:00 / 19:00 / 现在）、交接人（可选，不能选本人）
 * "确定离职"再确认一次（不可逆）
 */
import {ref, watch} from 'vue'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import FormTip from '@/setting/system/FormTip.vue'
import {toast} from '@/ui/toast'
import UserSelect from '@/user/select/UserSelect.vue'
import type {SelectKey} from '@/user/select/items'
import {dayjs} from '@/utils/dayjs'
import {disableShortcuts, type TeamUser} from './team'

const {user} = defineProps<{
    user: TeamUser | null
}>()

const emit = defineEmits<{
    done: []
}>()

const open = defineModel<boolean>('open', {default: false})
const time = ref<Date | null>(null)
const transfer = ref<SelectKey[]>([])
const loading = ref(false)
const shortcuts = disableShortcuts()

watch(open, value => {
    if (value) {
        time.value = null
        transfer.value = []
    }
})

async function submit() {
    if (!user) {
        return
    }
    loading.value = true
    try {
        const {msg} = await post('users/operation', {
            userid: user.userid,
            type: 'setdisable',
            disable_time: time.value ? dayjs(time.value).format('YYYY-MM-DD HH:mm') : '',
            ...transfer.value.length > 0 ? {transfer_userid: transfer.value[0]} : {},
        })
        toast.success(msg)
        open.value = false
        emit('done')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('操作离职')">
        <template v-if="user">
            <DooAlert type="danger" class="mb-5">{{ $L('正在进行帐号【ID:(*), (*)】离职操作。', user.userid, user.nickname) }}</DooAlert>
            <DooForm>
                <DooFormItem :label="$L('离职时间')">
                    <DooDatePicker v-model="time" type="datetime" format="YYYY/MM/DD HH:mm" :shortcuts="shortcuts" :placeholder="$L('选择离职时间')" />
                </DooFormItem>
                <DooFormItem :label="$L('交接人')">
                    <div class="w-full">
                        <UserSelect v-model="transfer" :disabled-choice="[user.userid]" :multiple-max="1" :title="$L('选择交接人')" />
                        <FormTip>{{ $L('可选，留空则不执行迁移') }}</FormTip>
                        <FormTip>{{ $L('(*) 负责的部门、项目、任务和文件将移交给交接人；同时退出所有群（如果是群主则转让给交接人）', user.nickname) }}</FormTip>
                    </div>
                </DooFormItem>
            </DooForm>
        </template>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooPopover confirm danger :title="$L('注意：离职操作不可逆！')" placement="top" @confirm="submit">
                <DooButton type="primary" :loading="loading">{{ $L('确定离职') }}</DooButton>
            </DooPopover>
        </template>
    </DooModal>
</template>
