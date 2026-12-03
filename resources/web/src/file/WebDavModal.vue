<script setup lang="ts">
/**
 * WebDAV 弹窗：连接地址、应用密码列表与新建 / 撤销 / 删除
 * - 打开时同时取状态和应用密码；未启用、没有权限时只显示提示
 * - 页面不是 HTTPS 时不能新建；有效的密码达到上限时也不能新建
 * - 新建成功后显示一次用户名和密码（关闭弹窗后清除，无法再次查看）
 *
 * <WebDavModal v-model:open="show" />
 */
import {computed, reactive, ref, watch} from 'vue'
import {Copy, Plus, Trash2, X} from 'lucide-vue-next'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {copyText} from '@/app/copy'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'

interface DavStatus {
    enabled: boolean
    allowed: boolean
    https: boolean
    url: string
    max_credentials: number
    default_expire_days: number
    max_expire_days: number
}

interface DavCredential {
    id: number
    name: string
    status: 'active' | 'expired' | 'revoked'
    public_id: string
    password_suffix: string
    expires_at: string | null
    last_used_at: string | null
}

const NAME_MAX = 100

const open = defineModel<boolean>('open', {default: false})

const loading = ref(0)
const status = ref<DavStatus | null>(null)
const credentials = ref<DavCredential[]>([])
const created = ref<{public_id: string, password: string} | null>(null)
const creating = ref(false)
const createOpen = ref(false)
const form = reactive({name: '', expireDays: null as number | null})

const available = computed(() => !!status.value?.enabled && status.value.allowed)
const canCreate = computed(() => {
    const value = status.value
    return !!value?.https && credentials.value.filter(item => item.status === 'active').length < value.max_credentials
})

function statusText(value: DavCredential['status']): string {
    switch (value) {
        case 'active':
            return $L('[credential_status].有效')
        case 'expired':
            return $L('已过期')
        default:
            return $L('已撤销')
    }
}

async function loadCredentials() {
    const {data} = await get<DavCredential[] | null>('file/dav/credentials')
    credentials.value = data ?? []
}

async function load() {
    loading.value++
    try {
        const [{data}] = await Promise.all([get<DavStatus>('file/dav/status'), loadCredentials()])
        status.value = data
        form.expireDays = data.default_expire_days
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

async function create() {
    if (!form.name.trim()) {
        toast.warning($L('请输入设备名称'))
        return
    }
    creating.value = true
    try {
        const {data} = await post<{public_id: string, password: string}>('file/dav/create', {name: form.name, expire_days: form.expireDays})
        created.value = data
        createOpen.value = false
        form.name = ''
        await loadCredentials()
    } catch (error) {
        alertApiError(error)
    } finally {
        creating.value = false
    }
}

function revoke(item: DavCredential) {
    void dialog.confirm({
        title: $L('撤销应用密码'),
        content: $L('撤销后，使用此应用密码连接的设备将立即断开。'),
        okType: 'danger',
        onOk: () => post('file/dav/revoke', {id: item.id}).then(load),
    })
}

function remove(item: DavCredential) {
    void dialog.confirm({
        title: $L('删除'),
        content: $L('你确定要删除吗？'),
        okType: 'danger',
        onOk: () => post('file/dav/delete', {id: item.id}).then(load),
    })
}

watch(open, show => {
    if (show) {
        void load()
    } else {
        created.value = null
        createOpen.value = false
    }
})
</script>

<template>
    <DooModal v-model:open="open" :title="$L('WebDAV')" :width="640">
        <div class="relative min-h-45">
            <div v-if="loading > 0" class="absolute inset-0 z-10 flex items-center justify-center bg-surface/60"><DooSpin /></div>

            <DooAlert v-if="status && !available" type="warning" show-icon>
                {{ status.enabled ? $L('你没有 WebDAV 使用权限') : $L('WebDAV 未启用') }}
            </DooAlert>

            <template v-else-if="status">
                <DooAlert v-if="!status.https" class="mb-3" type="warning" show-icon>{{ $L('当前页面不是 HTTPS，无法创建应用密码') }}</DooAlert>

                <section>
                    <h3 class="text-[15px] font-semibold text-text">{{ $L('连接地址') }}</h3>
                    <div class="mt-2 flex items-center gap-2">
                        <DooInput :model-value="status.url" class="min-w-0 flex-1" readonly />
                        <DooButton :icon="Copy" @click="copyText(status.url)">{{ $L('复制') }}</DooButton>
                    </div>
                </section>

                <DooAlert v-if="created" class="mt-5" type="success" show-icon>
                    {{ $L('应用密码已创建，请立即保存，关闭后无法再次查看。') }}
                    <template #desc>
                        <div v-for="field in [{label: $L('用户名'), value: created.public_id}, {label: $L('应用密码'), value: created.password}]" :key="field.label" class="mt-2.5">
                            <span>{{ field.label }}</span>
                            <div class="mt-2 flex items-center gap-2">
                                <DooInput :model-value="field.value" class="min-w-0 flex-1" readonly />
                                <DooButton :icon="Copy" @click="copyText(field.value)">{{ $L('复制') }}</DooButton>
                            </div>
                        </div>
                    </template>
                </DooAlert>

                <section class="mt-5">
                    <div class="mb-3 flex items-center justify-between">
                        <h3 class="text-[15px] font-semibold text-text">{{ $L('应用密码') }}</h3>
                        <DooButton v-if="!createOpen" type="primary" :icon="Plus" :disabled="!canCreate" @click="createOpen = true">{{ $L('新建') }}</DooButton>
                    </div>

                    <div v-if="createOpen" class="mb-3 rounded-lg border border-separator p-3.5">
                        <div class="flex flex-wrap gap-3">
                            <label class="flex min-w-50 flex-1 flex-col gap-1.5">
                                <span class="text-text-2">{{ $L('设备名称') }}</span>
                                <DooInput v-model="form.name" :maxlength="NAME_MAX" :placeholder="$L('例如：办公室电脑')" @keyup.enter="create" />
                            </label>
                            <label class="flex w-45 flex-col gap-1.5">
                                <span class="text-text-2">{{ $L('有效期') }}</span>
                                <DooInputNumber v-model="form.expireDays" :min="1" :max="status.max_expire_days" :precision="0">
                                    <template #append>{{ $L('[day_unit].天') }}</template>
                                </DooInputNumber>
                            </label>
                        </div>
                        <div class="mt-3 flex justify-end gap-2">
                            <DooButton @click="createOpen = false">{{ $L('取消') }}</DooButton>
                            <DooButton type="primary" :loading="creating" @click="create">{{ $L('创建') }}</DooButton>
                        </div>
                    </div>

                    <ul v-if="credentials.length > 0" class="divide-y divide-separator rounded-lg border border-separator">
                        <li v-for="item in credentials" :key="item.id" class="flex items-center gap-3 px-3.5 py-3">
                            <div class="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-text-3">
                                <div class="flex min-w-0 items-center gap-2">
                                    <strong class="truncate text-[14px] text-text">{{ item.name }}</strong>
                                    <DooTag size="small" :type="item.status === 'active' ? 'success' : 'default'">{{ statusText(item.status) }}</DooTag>
                                </div>
                                <span class="truncate">{{ item.public_id }} · ****{{ item.password_suffix }}</span>
                                <span>
                                    {{ $L('有效期至') }}：{{ item.expires_at || $L('永久') }}
                                    <template v-if="item.last_used_at"> · {{ $L('最近使用') }}：{{ item.last_used_at }}</template>
                                </span>
                            </div>
                            <DooButton v-if="item.status === 'active'" v-tooltip="$L('撤销')" type="text" :icon="X" :aria-label="$L('撤销')" @click="revoke(item)" />
                            <DooButton v-else v-tooltip="$L('删除')" type="text" :icon="Trash2" :aria-label="$L('删除')" @click="remove(item)" />
                        </li>
                    </ul>
                    <div v-else-if="!createOpen" class="py-6 text-center text-text-3">{{ $L('暂无应用密码') }}</div>
                </section>
            </template>
        </div>
        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
        </template>
    </DooModal>
</template>
