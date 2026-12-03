<script setup lang="ts">
/**
 * 状态设置（640 宽）：状态负责人（最多 5 人）与流转模式、限制负责人、关联列表
 * - 保存时 emit submit 交给工作流抽屉改本地数据，跟着工作流一起保存
 */
import {$L} from '@/i18n'
import {computed, ref, watch} from 'vue'
import SettingBlock from '../manage/SettingBlock.vue'
import UserSelect from '@/user/select/UserSelect.vue'
import type {SelectKey} from '@/user/select/items'
import {useColumnStore} from '../columns'
import {sortColumns} from '../panel/board'
import type {FlowState, FlowUserType} from './workflow'

export type FlowStatePatch = Pick<FlowState, 'userids' | 'usertype' | 'userlimit' | 'columnid'>

const {state, projectId} = defineProps<{
    state: FlowState | null
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    submit: [patch: FlowStatePatch]
}>()

const columnStore = useColumnStore()
const columns = computed(() => sortColumns(columnStore.ofProject(projectId)))

const userids = ref<SelectKey[]>([])
const usertype = ref<FlowUserType>('add')
const userlimit = ref<0 | 1>(0)
const columnid = ref<number | ''>('')
const name = computed(() => state?.name ?? '')

watch(open, show => {
    if (show && state) {
        userids.value = [...state.userids]
        usertype.value = state.usertype
        userlimit.value = state.userlimit
        columnid.value = state.columnid || ''
    }
})

function submit() {
    emit('submit', {
        userids: userids.value.map(Number),
        usertype: usertype.value,
        userlimit: userlimit.value,
        columnid: Number(columnid.value) || 0,
    })
    open.value = false
}
</script>

<template>
    <DooModal v-model:open="open" :title="`${$L('状态设置')} (${name})`" :width="640">
        <DooForm>
            <SettingBlock :title="$L('状态负责人')">
                <DooFormItem :label="$L('状态负责人')">
                    <UserSelect v-model="userids" :project-id="projectId" :multiple-max="5" :title="$L('选择状态负责人')" />
                </DooFormItem>
                <DooFormItem :label="$L('流转模式')">
                    <DooRadioGroup v-model="usertype">
                        <DooRadio value="add">{{ $L('添加模式') }}</DooRadio>
                        <DooRadio value="replace">{{ $L('流转模式') }}</DooRadio>
                        <DooRadio value="merge">{{ $L('剔除模式') }}</DooRadio>
                    </DooRadioGroup>
                    <div class="py-[5px] leading-5.5 break-all text-text-3">
                        <template v-if="usertype === 'replace'">{{ $L('流转到【(*)】时改变任务负责人为状态负责人，原本的任务负责人移至协助人员。', name) }}</template>
                        <template v-else-if="usertype === 'merge'">{{ $L('流转到【(*)】时改变任务负责人为状态负责人（并保留操作状态的人员），原本的任务负责人移至协助人员。', name) }}</template>
                        <template v-else>{{ $L('流转到【(*)】时添加状态负责人至任务负责人。', name) }}</template>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('限制负责人')">
                    <DooSwitch v-model="userlimit" :true-value="1" :false-value="0" />
                    <div class="py-[5px] leading-5.5 break-all text-text-3">{{ $L('流转到【(*)】时，[任务负责人] 和 [项目管理员] 可以修改状态。', name) }}</div>
                </DooFormItem>
            </SettingBlock>
            <SettingBlock :title="$L('关联列表')">
                <DooFormItem :label="$L('关联列表')">
                    <DooSelect v-model="columnid" :placeholder="$L('选择关联列表')">
                        <DooOption v-for="column in columns" :key="column.id" :value="column.id">{{ column.name }}</DooOption>
                    </DooSelect>
                    <div class="py-[5px] leading-5.5 break-all text-text-3">
                        {{ $L('流转到【(*)】时自动将任务移动至关联列表。', name) }}
                        <a v-if="columnid" class="cursor-pointer text-primary" @click="columnid = ''">{{ $L('取消关联') }}</a>
                    </div>
                </DooFormItem>
            </SettingBlock>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
