<script setup lang="ts">
/**
 * 共享设置（仅所有者）：共享给所有人或指定成员（最多 100，已共享的不能再选）并选权限；下方列出已共享成员，改权限或删除即时提交
 * - 文件夹里已有共享文件夹时后端返回 -3001，确认后强制共享（子文件夹的共享被取消）；取消时权限改回原值
 *
 * <FileShareModal v-model:open="show" :file="file" />
 */
import {computed, reactive, ref, watch} from 'vue'
import {ApiError, get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useFileStore, type FileItem} from './store'

/** 0 只读、1 读写、-1 删除 */
type Permission = 0 | 1 | -1

interface ShareMember {
    userid: number
    permission: Permission
}

const SUB_SHARE = -3001
const MAX_MEMBERS = 100

const {file} = defineProps<{
    file: FileItem | null
}>()

const open = defineModel<boolean>('open', {default: false})

const store = useFileStore()
const scope = ref<'all' | 'custom'>('all')
const userids = ref<SelectKey[]>([])
const permission = ref<Permission>(1)
const members = ref<ShareMember[]>([])
const loading = ref(0)
const updating = reactive(new Set<number>())

const already = computed(() => [...members.value.map(item => item.userid), ...file ? [file.userid] : []])

watch(open, show => {
    if (show && file) {
        scope.value = 'all'
        userids.value = []
        permission.value = 1
        members.value = []
        void load()
    }
})

async function load() {
    const id = file?.id
    loading.value++
    try {
        const {data} = await get<{id: number, list: ShareMember[]}>('file/share', {id})
        if (data.id === file?.id) {
            members.value = data.list.map(({userid, permission}) => ({userid, permission}))
        }
    } catch (error) {
        open.value = false
        alertApiError(error)
    } finally {
        loading.value--
    }
}

/** 提交共享设置；遇到子文件夹已共享时确认后强制提交，返回是否成功 */
async function update(targets: number[], value: Permission, force = false): Promise<boolean> {
    try {
        const {data, msg} = await post<FileItem>('file/share/update', {id: file?.id, userids: targets, permission: value, force: force ? 1 : 0})
        toast.success(msg)
        store.save(data)
        return true
    } catch (error) {
        if (error instanceof ApiError && error.ret === SUB_SHARE) {
            const ok = await dialog.confirm({content: $L('此文件夹内已有共享文件夹，子文件的共享状态将被取消，是否继续？')})
            return ok && await update(targets, value, true)
        }
        alertApiError(error)
        return false
    }
}

async function share() {
    const targets = scope.value === 'all' ? [0] : userids.value.filter((key): key is number => typeof key === 'number')
    if (targets.length === 0) {
        toast.warning($L('请选择共享成员'))
        return
    }
    loading.value++
    try {
        if (await update(targets, permission.value)) {
            userids.value = []
            void load()
        }
    } finally {
        loading.value--
    }
}

async function change(member: ShareMember, value: Permission) {
    if (updating.has(member.userid)) {
        return
    }
    updating.add(member.userid)
    try {
        if (await update([member.userid], value)) {
            if (value === -1) {
                members.value = members.value.filter(item => item !== member)
            } else {
                member.permission = value
            }
        }
    } finally {
        updating.delete(member.userid)
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('共享设置')">
        <div class="flex items-end gap-2.5" :class="members.length > 0 ? 'mb-3' : 'mb-6.5'">
            <div class="min-w-0 flex-1">
                <DooRadioGroup v-model="scope">
                    <DooRadio value="all">{{ $L('所有人') }}</DooRadio>
                    <DooRadio value="custom">{{ $L('指定成员') }}</DooRadio>
                </DooRadioGroup>
                <UserSelect
                    v-if="scope === 'custom'"
                    v-model="userids"
                    class="mt-2.5"
                    :disabled-choice="already"
                    :multiple-max="MAX_MEMBERS"
                    :placeholder="$L('选择共享成员')"
                    :avatar-size="24"
                    border
                />
            </div>
            <DooSelect v-model="permission" class="w-auto! max-w-30 shrink-0" :placeholder="$L('权限')">
                <DooOption :value="1">{{ $L('读/写') }}</DooOption>
                <DooOption :value="0">{{ $L('只读') }}</DooOption>
            </DooSelect>
            <DooButton type="primary" class="shrink-0" :loading="loading > 0" @click="share">{{ $L('共享') }}</DooButton>
        </div>
        <div v-if="members.length > 0" class="border-t border-separator pt-4">
            <div class="mb-3.5 px-0.5">{{ $L('已共享成员') }}:</div>
            <ul class="mb-6.5 max-h-125 space-y-3 overflow-auto">
                <li v-for="member in members" :key="member.userid" class="flex items-center gap-2">
                    <div class="flex min-w-0 flex-1 items-center gap-1.5">
                        <template v-if="member.userid === 0">
                            <DialogAvatar :size="32" />
                            <span class="truncate">{{ $L('所有人') }}</span>
                        </template>
                        <template v-else>
                            <UserAvatar :userid="member.userid" :size="32" />
                            <UserName :userid="member.userid" class="truncate" />
                        </template>
                    </div>
                    <DooSelect
                        :model-value="member.permission"
                        class="w-auto! max-w-30 shrink-0"
                        :disabled="updating.has(member.userid)"
                        @update:model-value="value => change(member, value as Permission)"
                    >
                        <DooOption :value="1">{{ $L('读/写') }}</DooOption>
                        <DooOption :value="0">{{ $L('只读') }}</DooOption>
                        <DooOption :value="-1" danger>{{ $L('删除') }}</DooOption>
                    </DooSelect>
                </li>
            </ul>
        </div>
    </DooModal>
</template>
