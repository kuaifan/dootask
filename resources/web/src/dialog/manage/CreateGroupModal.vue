<script setup lang="ts">
/**
 * 创建群组（命令 group.create，可带预选成员）：群头像、群成员（自己不能取消，最多 100）、群名称（选填）
 * - 创建成功后打开新会话
 * - App 共享 WebView 竖屏里有原生建群页时交给原生页
 */
import {onScopeDispose, ref} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {openNativeCreateGroup} from '@/shared-webview/user'
import {registerCommand} from '@/shell/commands'
import {toast} from '@/ui/toast'
import ImageUpload from '@/upload/ImageUpload.vue'
import type {ImageValue} from '@/upload/image'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import {createGroup} from '../group'
import {openDialog} from '../open'

const user = useUserStore()

const open = ref(false)
const avatar = ref<ImageValue[]>([])
const userids = ref<SelectKey[]>([])
const name = ref('')
const loading = ref(false)

onScopeDispose(registerCommand('group.create', preset => {
    if (openNativeCreateGroup(preset)) {
        return
    }
    avatar.value = []
    userids.value = preset?.length ? [...new Set([user.userId, ...preset])] : [user.userId]
    name.value = ''
    open.value = true
}))

async function submit() {
    loading.value = true
    try {
        const {dialog, msg} = await createGroup(userids.value.filter((key): key is number => !isGroupKey(key)), name.value.trim(), avatar.value[0]?.path ?? '')
        toast.success(msg)
        open.value = false
        void openDialog(dialog.id)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('创建群组')">
        <DooForm @submit="submit">
            <DooFormItem :label="$L('群头像')">
                <ImageUpload v-model="avatar" :width="512" :height="512" whcut="cover" />
            </DooFormItem>
            <DooFormItem :label="$L('群成员')">
                <UserSelect v-model="userids" :uncancelable="[user.userId]" :multiple-max="100" show-bot :title="$L('选择项目成员')" />
            </DooFormItem>
            <DooFormItem :label="$L('群名称')">
                <DooInput v-model="name" :placeholder="$L('输入群名称（选填）')" />
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('创建') }}</DooButton>
        </template>
    </DooModal>
</template>
