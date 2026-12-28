<script setup lang="ts">
/**
 * 文件链接弹窗：打开时取链接并自动复制；有写权限时可切换游客访问（重新取链接，提示修改成功）、刷新链接（确认后刷新并复制）
 * - 仅切换游客访问时传 guest_access，打开/刷新时不传以避免覆盖现有设置；只读用户禁用游客访问开关
 * - 游客访问的状态写回文件缓存；取链接失败时关闭弹窗并报错
 *
 * <FileLinkModal v-model:open="show" :file="file" />
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {TriangleAlert} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {copyText} from '@/app/copy'
import {$L} from '@/i18n'
import type DooInput from '@/ui/DooInput.vue'
import {toast} from '@/ui/toast'
import {useFileStore, type FileItem} from './store'

type FetchMode = 'open' | 'refresh' | 'guest'

const {file} = defineProps<{
    file: FileItem | null
}>()

const open = defineModel<boolean>('open', {default: false})

const store = useFileStore()
const field = useTemplateRef<InstanceType<typeof DooInput>>('field')
const url = ref('')
const guestAccess = ref(false)
const serverPermission = ref<number | null>(null)
const loading = ref(0)

const canManageGuest = computed(() => {
    if (serverPermission.value !== null) {
        return serverPermission.value >= 1
    }
    return !!file && file.permission >= 1
})

watch(open, show => {
    if (show && file) {
        url.value = ''
        serverPermission.value = null
        guestAccess.value = !!file.guest_access
        void fetch('open')
    }
})

async function fetch(mode: FetchMode, rollbackGuestAccess?: boolean) {
    const id = file?.id
    if (!id) {
        return
    }
    loading.value++
    try {
        const params: Record<string, string | number> = {
            id,
            refresh: mode === 'refresh' ? 'yes' : 'no',
        }
        if (mode === 'guest') {
            params.guest_access = guestAccess.value ? 'yes' : 'no'
        }
        const {data} = await get<{url: string, guest_access?: number | boolean, permission?: number}>('file/link', params)
        url.value = data.url
        if (data.guest_access !== undefined) {
            guestAccess.value = !!data.guest_access
        }
        if (typeof data.permission === 'number') {
            serverPermission.value = data.permission
        }
        const current = store.find(id)
        if (current) {
            store.save({
                ...current,
                guest_access: guestAccess.value ? 1 : 0,
                ...(typeof data.permission === 'number' ? {permission: data.permission} : {}),
            })
        }
        if (mode === 'guest') {
            toast.success($L('修改成功'))
        } else {
            copy()
        }
    } catch (error) {
        if (mode === 'guest' && rollbackGuestAccess !== undefined) {
            guestAccess.value = rollbackGuestAccess
        } else {
            open.value = false
        }
        alertApiError(error)
    } finally {
        loading.value--
    }
}

function changeGuest(value: unknown) {
    if (!canManageGuest.value || loading.value > 0) {
        return
    }
    const prev = guestAccess.value
    guestAccess.value = !!value
    if (url.value) {
        void fetch('guest', prev)
    }
}

function copy() {
    if (!url.value) {
        return
    }
    field.value?.focus()
    field.value?.select()
    void copyText(url.value)
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('文件链接')">
        <div class="-mt-2.5 mb-2">{{ $L('文件名称') }}: {{ file?.name }}</div>
        <DooInput ref="field" :model-value="url" type="textarea" :rows="2" readonly @focus="field?.select()" />
        <div class="my-3">
            <DooCheckbox :model-value="guestAccess" :disabled="!canManageGuest || loading > 0" @update:model-value="changeGuest">{{ $L('允许游客访问此链接') }}</DooCheckbox>
            <div v-if="guestAccess" class="mt-1.5 flex items-center gap-1 text-warning-text">
                <DooIcon :icon="TriangleAlert" />
                {{ $L('警告：任何人都可通过此链接访问文件') }}
            </div>
        </div>
        <div class="pt-1.5 text-[12px] text-text-3">
            {{ $L('可通过此链接浏览文件。') }}
            <DooPopover confirm :title="$L('注意：刷新将导致原来的链接失效！')" @confirm="fetch('refresh')">
                <a class="cursor-pointer text-primary">{{ $L('刷新链接') }}</a>
            </DooPopover>
        </div>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading > 0" @click="copy">{{ $L('复制') }}</DooButton>
        </template>
    </DooModal>
</template>
