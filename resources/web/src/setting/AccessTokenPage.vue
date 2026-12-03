<script setup lang="ts">
/**
 * 访问令牌（设置子页 access-token）：给 MCP 客户端、脚本等外部程序用的个人访问令牌
 * - 令牌权限等同本人，但不能管理令牌、改密码 / 邮箱、注销帐号、管理登录设备
 * - 新建成功后显示一次明文（离开页面后清除，无法再次查看）
 */
import {computed, onMounted, reactive, ref} from 'vue'
import {Copy, Plus, Trash2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {copyText} from '@/app/copy'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {type AccessToken, createAccessToken, deleteAccessToken, EXPIRE_OPTIONS, fetchAccessTokens} from './access-token'

const NAME_MAX = 100

const tokens = ref<AccessToken[]>([])
const max = ref(0)
const loading = ref(false)
const created = ref('')
const createOpen = ref(false)
const creating = ref(false)
const form = reactive({name: '', expireDays: 90})

const canCreate = computed(() => tokens.value.length < max.value)

function expireLabel(days: number): string {
    return days > 0 ? $L('(*)天', days) : $L('永久')
}

async function load() {
    loading.value = true
    try {
        const data = await fetchAccessTokens()
        tokens.value = data.list
        max.value = data.max
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

async function create() {
    if (!form.name.trim()) {
        toast.warning($L('请输入令牌名称'))
        return
    }
    creating.value = true
    try {
        const data = await createAccessToken(form.name, form.expireDays)
        created.value = data.token
        createOpen.value = false
        form.name = ''
        await load()
    } catch (error) {
        alertApiError(error)
    } finally {
        creating.value = false
    }
}

function remove(item: AccessToken) {
    void dialog.confirm({
        title: $L('删除访问令牌'),
        content: $L('删除后，使用此令牌的程序将立即无法访问。'),
        okType: 'danger',
        onOk: async () => {
            const msg = await deleteAccessToken(item.id)
            void load()
            return msg
        },
    })
}

onMounted(load)
</script>

<template>
    <div class="flex flex-col gap-4" :class="windowState.portrait ? 'p-4' : 'px-10 py-6'">
        <p class="text-[14px] leading-[22px] text-text-3">
            {{ $L('访问令牌用于 MCP 客户端、脚本等外部程序，权限等同本人。使用时放在请求头 Authorization: Bearer <令牌> 中。') }}
        </p>

        <DooAlert v-if="created" type="success" show-icon>
            {{ $L('访问令牌已创建，请立即保存，离开页面后无法再次查看。') }}
            <template #desc>
                <div class="mt-2 flex items-center gap-2">
                    <DooInput :model-value="created" class="min-w-0 flex-1" readonly />
                    <DooButton :icon="Copy" @click="copyText(created)">{{ $L('复制') }}</DooButton>
                </div>
            </template>
        </DooAlert>

        <div v-if="createOpen" class="rounded-lg border border-separator p-3.5">
            <div class="flex flex-wrap gap-3">
                <label class="flex min-w-50 flex-1 flex-col gap-1.5">
                    <span class="text-text-2">{{ $L('令牌名称') }}</span>
                    <DooInput v-model="form.name" :maxlength="NAME_MAX" :placeholder="$L('例如：Claude Desktop')" @keyup.enter="create" />
                </label>
                <label class="flex w-45 flex-col gap-1.5">
                    <span class="text-text-2">{{ $L('有效期') }}</span>
                    <DooSelect v-model="form.expireDays">
                        <DooOption v-for="days in EXPIRE_OPTIONS" :key="days" :value="days">{{ expireLabel(days) }}</DooOption>
                    </DooSelect>
                </label>
            </div>
            <div class="mt-3 flex justify-end gap-2">
                <DooButton @click="createOpen = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="creating" @click="create">{{ $L('创建') }}</DooButton>
            </div>
        </div>
        <div v-else class="flex items-center justify-between gap-3">
            <span class="text-[14px] text-text-2">{{ $L('已创建 (*)/(*)', tokens.length, max) }}</span>
            <DooButton type="primary" :icon="Plus" :disabled="!canCreate" @click="createOpen = true">{{ $L('新建令牌') }}</DooButton>
        </div>

        <div v-if="loading && tokens.length === 0" class="flex justify-center p-6">
            <DooSpin />
        </div>
        <ul v-else-if="tokens.length > 0" class="divide-y divide-separator rounded-lg border border-separator">
            <li v-for="item in tokens" :key="item.id" class="flex items-center gap-3 px-3.5 py-3">
                <div class="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-text-3">
                    <div class="flex min-w-0 items-center gap-2">
                        <strong class="truncate text-[14px] text-text">{{ item.name }}</strong>
                        <DooTag v-if="item.expired" size="small">{{ $L('已过期') }}</DooTag>
                    </div>
                    <span>dtp_****{{ item.token_suffix }} · {{ $L('有效期至') }}：{{ item.expires_at || $L('永久') }}</span>
                    <span>{{ $L('最近使用') }}：{{ item.last_used_at ? `${item.last_used_at}${item.last_used_ip ? ` (${item.last_used_ip})` : ''}` : $L('从未使用') }}</span>
                </div>
                <DooButton v-tooltip="$L('删除')" type="text" :icon="Trash2" :aria-label="$L('删除')" @click="remove(item)" />
            </li>
        </ul>
        <div v-else-if="!createOpen" class="py-6 text-center text-text-3">{{ $L('暂无访问令牌') }}</div>
    </div>
</template>
