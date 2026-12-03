<script setup lang="ts">
/**
 * 成员管理：项目管理员（仅主负责人可设置，最多 20 人，不能选负责人）、项目成员（最多 100 人，负责人和管理员不能取消）
 * - 有人被移除或被罢免管理员时，保存前在气泡里确认（列出将被移除 / 罢免的人）
 */
import {$L} from '@/i18n'
import {computed, ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import UserSelect from '@/user/select/UserSelect.vue'
import type {SelectKey} from '@/user/select/items'
import {useUserStore} from '@/user/store'
import type {Project} from '../store'
import {removedIds, saveMembers} from './manage'

const {project} = defineProps<{
    project: Project
}>()

const open = defineModel<boolean>('open', {default: false})

const user = useUserStore()
const userids = ref<SelectKey[]>([])
const deputyIds = ref<SelectKey[]>([])
const loading = ref(false)
let before: number[] = []
let deputyBefore: number[] = []

/** 主负责人才能设置项目管理员 */
const isOwner = computed(() => project.owner_userid === user.userId)
const ownerId = computed(() => project.owner_userid ?? 0)
const memberLocked = computed<SelectKey[]>(() => [ownerId.value, ...deputyIds.value])
const waitRemove = computed(() => removedIds(before, userids.value.map(Number)))
const waitDemote = computed(() => removedIds(deputyBefore, deputyIds.value.map(Number)))

watch(open, show => {
    if (show) {
        before = (project.project_user ?? []).map(({userid}) => userid)
        deputyBefore = [...project.deputy_userids ?? []]
        userids.value = [...before]
        deputyIds.value = [...deputyBefore]
    }
})

async function submit() {
    loading.value = true
    try {
        toast.success(await saveMembers(project.id, userids.value.map(Number), isOwner.value ? deputyIds.value.map(Number) : null))
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('成员管理')">
        <DooForm>
            <DooFormItem v-if="isOwner" :label="$L('项目管理员')">
                <UserSelect v-model="deputyIds" :uncancelable="[ownerId]" :disabled-choice="[ownerId]" :multiple-max="20" :title="$L('选择项目管理员')" />
            </DooFormItem>
            <DooFormItem :label="$L('项目成员')">
                <UserSelect v-model="userids" :uncancelable="memberLocked" :multiple-max="100" :title="$L('选择项目成员')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooPopover
                v-if="waitRemove.length > 0 || waitDemote.length > 0"
                confirm
                danger
                :title="$L('请确认以下操作，注意此操作不可逆！')"
                :width="300"
                placement="top"
                @confirm="submit"
            >
                <DooButton type="primary" :loading="loading">{{ $L('保存') }}</DooButton>
                <template #desc>
                    <template v-if="waitRemove.length > 0">
                        <p>{{ $L('移除成员负责的任务将变成无负责人。') }}</p>
                        <ul class="mt-1.5 leading-[26px]">
                            <li class="font-semibold">{{ $L('即将移除') }}：</li>
                            <li v-for="id in waitRemove" :key="id" class="flex items-center gap-1.5">
                                <UserAvatar :userid="id" :size="20" />
                                <UserName class="min-w-0 truncate" :userid="id" />
                            </li>
                        </ul>
                    </template>
                    <ul v-if="waitDemote.length > 0" class="mt-1.5 leading-[26px]">
                        <li class="font-semibold">{{ $L('即将罢免项目管理员') }}：</li>
                        <li v-for="id in waitDemote" :key="id" class="flex items-center gap-1.5">
                            <UserAvatar :userid="id" :size="20" />
                            <UserName class="min-w-0 truncate" :userid="id" />
                        </li>
                    </ul>
                </template>
            </DooPopover>
            <DooButton v-else type="primary" :loading="loading" @click="submit">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
