<script setup lang="ts">
/**
 * License（设置子页 license，管理员）：在线授权 / 离线授权两个标签
 * - 进页面先用缓存的在线授权数据秒开，同时静默续期刷新再取最新数据；没缓存时显示骨架
 * - 默认标签：已绑在线 → 在线；有有效离线授权 → 离线；其余 → 在线
 * - 在线：已登录看账号、套餐、状态，设备不符或快到期时出告警；未登录用邮箱验证码登录或申请试用，多条授权时选一条
 * - 离线：粘贴 License 提交，看 SN / MAC 是否与本机一致；已绑在线时可改绑离线
 */
import {computed, onBeforeUnmount, onMounted, reactive, ref} from 'vue'
import {LoaderCircle} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {dayjs} from '@/utils/dayjs'
import {
    confirmLicenseLogin,
    deviceMatch,
    fetchLicense,
    joinInfo,
    type LicenseCandidate,
    type LicenseData,
    loginLicense,
    logoutLicense,
    offlineValid,
    onlineAlert,
    onlineHealth,
    readOnlineCache,
    refreshOnlineLicense,
    saveLicense,
    sendLicenseCode,
    stageText,
    trialLicense,
    writeOnlineCache,
} from './license'
import SettingForm from './SettingForm.vue'

type Mode = 'online' | 'offline'
type OnlineAction = '' | 'login' | 'trial' | 'logout' | 'relogin'

const CODE_COOLDOWN = 60

const data = ref<LicenseData>({license: '', info: {}, macs: [], doo_sn: '', user_count: 0, error: [], online: {mode: 'offline'}})
const loaded = ref(false)
const firstLoading = ref(true)
const refreshing = ref(false)
const mode = ref<Mode>('online')
let modeDecided = false

const offlineLicense = ref('')
const offlineMore = ref(false)
const offlineSaving = ref(false)
const rebindOpen = ref(false)
const rebindLicense = ref('')

const onlineForm = reactive({email: '', code: ''})
const codeSent = ref(false)
const maskedEmail = ref('')
const countdown = ref(0)
const onlineAction = ref<OnlineAction>('')
let countdownTimer: ReturnType<typeof setInterval> | undefined

const candidateOpen = ref(false)
const candidates = ref<LicenseCandidate[]>([])
const candidateChoice = ref(0)
const candidateSubmitting = ref(false)

const online = computed(() => data.value.online)
const onlineActive = computed(() => online.value.mode === 'online')
const onlineBusy = computed(() => onlineAction.value !== '')
const match = computed(() => deviceMatch(data.value))
const alert = computed(() => onlineAlert(data.value))
const health = computed(() => onlineHealth(data.value))
const mismatch = computed(() => !!data.value.info.sn && (!match.value.sn || !match.value.mac))
const sendText = computed(() => countdown.value > 0 ? $L('(*)秒后重发', countdown.value) : $L('发送验证码'))

const HEALTH = {
    ok: {text: 'text-success-text', dot: 'bg-success'},
    warning: {text: 'text-warning-text', dot: 'bg-warning'},
    error: {text: 'font-medium text-danger-text', dot: 'bg-danger'},
}

function formatTime(value: string | null | undefined): string {
    return value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '-'
}

function chooseMode() {
    if (modeDecided) {
        return
    }
    modeDecided = true
    if (!onlineActive.value && offlineValid(data.value)) {
        mode.value = 'offline'
    }
}

function apply(value: LicenseData) {
    data.value = value
    offlineLicense.value = value.license
    loaded.value = true
    writeOnlineCache(value.online)
    chooseMode()
}

async function load() {
    try {
        apply(await fetchLicense())
    } catch (error) {
        alertApiError(error)
    } finally {
        firstLoading.value = false
    }
}

onMounted(async () => {
    const cached = readOnlineCache()
    if (cached) {
        data.value.online = cached
        firstLoading.value = false
        modeDecided = true
    }
    refreshing.value = true
    await refreshOnlineLicense().catch(() => {})
    await load()
    refreshing.value = false
})

onBeforeUnmount(stopCountdown)

// ---- 离线 ----

async function submitOffline() {
    offlineSaving.value = true
    try {
        apply(await saveLicense(offlineLicense.value))
        toast.success($L('修改成功'))
    } catch (error) {
        alertApiError(error)
    } finally {
        offlineSaving.value = false
    }
}

function closeRebind() {
    rebindOpen.value = false
    rebindLicense.value = ''
}

function submitRebind() {
    if (!rebindLicense.value.trim()) {
        toast.error($L('请输入License'))
        return
    }
    void dialog.confirm({
        title: $L('绑定离线授权'),
        content: $L('当前已绑定在线授权，绑定离线后将替换当前授权并释放在线座位，是否继续？'),
        okType: 'warning',
        onOk: async () => {
            offlineSaving.value = true
            try {
                apply(await saveLicense(rebindLicense.value))
                toast.success($L('修改成功'))
                closeRebind()
            } catch (error) {
                alertApiError(error)
            } finally {
                offlineSaving.value = false
            }
        },
    })
}

// ---- 在线 ----

function stopCountdown() {
    clearInterval(countdownTimer)
    countdown.value = 0
}

function resetOnlineForm() {
    onlineForm.email = ''
    onlineForm.code = ''
    codeSent.value = false
    maskedEmail.value = ''
    stopCountdown()
}

/** 绑定在线的起点：有有效离线授权时先确认替换 */
function sendCode() {
    if (countdown.value > 0 || onlineBusy.value) {
        return
    }
    if (!onlineForm.email) {
        toast.error($L('请输入邮箱'))
        return
    }
    const send = async () => {
        try {
            maskedEmail.value = await sendLicenseCode(onlineForm.email)
        } catch (error) {
            alertApiError(error)
            return
        }
        codeSent.value = true
        countdown.value = CODE_COOLDOWN
        clearInterval(countdownTimer)
        countdownTimer = setInterval(() => {
            if (--countdown.value <= 0) {
                stopCountdown()
            }
        }, 1000)
    }
    if (offlineValid(data.value)) {
        void dialog.confirm({
            title: $L('绑定在线授权'),
            content: $L('当前已绑定离线授权，绑定在线后将替换当前授权，是否继续？'),
            okType: 'warning',
            onOk: () => void send(),
        })
    } else {
        void send()
    }
}

function checkOnlineForm(): boolean {
    if (!onlineForm.email || !onlineForm.code) {
        toast.error($L('请输入邮箱和验证码'))
        return false
    }
    return true
}

/** 失败时验证码多半已被消费：清掉验证码并解除倒计时，让用户重新发 */
function codeConsumed(error: unknown) {
    alertApiError(error)
    onlineForm.code = ''
    stopCountdown()
}

async function login() {
    if (!checkOnlineForm()) {
        return
    }
    onlineAction.value = 'login'
    try {
        const list = await loginLicense(onlineForm.email, onlineForm.code)
        if (list) {
            candidates.value = list
            candidateChoice.value = list[0]?.entitlement_id ?? 0
            candidateOpen.value = true
            return
        }
        toast.success($L('授权成功'))
        resetOnlineForm()
        void load()
    } catch (error) {
        codeConsumed(error)
    } finally {
        onlineAction.value = ''
    }
}

async function confirmCandidate() {
    if (!candidateChoice.value) {
        toast.error($L('请选择要使用的授权'))
        return
    }
    candidateSubmitting.value = true
    try {
        await confirmLicenseLogin(onlineForm.email, onlineForm.code, candidateChoice.value)
        toast.success($L('授权成功'))
        candidateOpen.value = false
        resetOnlineForm()
        void load()
    } catch (error) {
        alertApiError(error)
    } finally {
        candidateSubmitting.value = false
    }
}

async function trial() {
    if (!checkOnlineForm()) {
        return
    }
    onlineAction.value = 'trial'
    try {
        await trialLicense(onlineForm.email, onlineForm.code)
        toast.success($L('试用已开通'))
        resetOnlineForm()
        void load()
    } catch (error) {
        codeConsumed(error)
    } finally {
        onlineAction.value = ''
    }
}

async function logout(action: 'logout' | 'relogin') {
    onlineAction.value = action
    try {
        await logoutLicense()
        if (action === 'logout') {
            toast.success($L('已退出在线授权'))
        }
        await load()
    } catch (error) {
        alertApiError(error)
    } finally {
        onlineAction.value = ''
    }
}

function confirmLogout() {
    void dialog.confirm({content: $L('确定退出在线授权？'), okType: 'danger', onOk: () => void logout('logout')})
}

function confirmRelogin() {
    void dialog.confirm({
        title: $L('重新登录授权'),
        content: $L('将释放当前设备占用的授权座位并回到登录，确定继续？'),
        okType: 'warning',
        onOk: () => void logout('relogin'),
    })
}

const INFO = 'flex flex-col gap-2 text-[14px] leading-[22px]'
const ROW = 'flex items-start gap-1.5'
const LABEL = 'shrink-0 text-text-3'
const VALUE = 'min-w-0 break-all text-text'
const FIELD = 'max-w-[460px]'
</script>

<template>
    <SettingForm :hide-footer="mode === 'online' && firstLoading">
        <DooTabs v-model="mode">
            <DooTabPane name="online" :label="$L('在线授权')" />
            <DooTabPane name="offline" :label="$L('离线授权')" />
        </DooTabs>

        <!-- 在线授权 -->
        <div v-if="mode === 'online'" class="relative pb-6">
            <div v-if="firstLoading || refreshing" class="absolute top-0 right-0 flex items-center gap-1.5 text-[12px] text-text-3">
                <DooIcon class="animate-spin-slow text-[14px] text-primary" :icon="LoaderCircle" />{{ firstLoading ? $L('加载中...') : $L('刷新中') }}
            </div>
            <ul v-if="firstLoading" :class="INFO">
                <li :class="ROW"><span :class="LABEL">{{ $L('账号') }}:</span><span class="mt-1 h-3.5 w-36 animate-pulse rounded-sm bg-skeleton" /></li>
                <li :class="ROW"><span :class="LABEL">{{ $L('套餐') }}:</span><span class="mt-1 h-3.5 w-24 animate-pulse rounded-sm bg-skeleton" /></li>
                <li :class="ROW"><span :class="LABEL">{{ $L('使用人数') }}:</span><span class="mt-1 h-3.5 w-16 animate-pulse rounded-sm bg-skeleton" /></li>
                <li :class="ROW"><span :class="LABEL">{{ $L('授权有效期') }}:</span><span class="mt-1 h-3.5 w-36 animate-pulse rounded-sm bg-skeleton" /></li>
                <li :class="ROW"><span :class="LABEL">{{ $L('当前状态') }}:</span><span class="mt-1 h-3.5 w-24 animate-pulse rounded-sm bg-skeleton" /></li>
            </ul>
            <template v-else-if="onlineActive">
                <DooAlert v-if="alert" class="mb-4 max-w-[560px]" :type="alert.type" show-icon>
                    {{ alert.title }}
                    <template #desc>{{ alert.desc }}</template>
                </DooAlert>
                <ul :class="INFO">
                    <li :class="ROW"><span :class="LABEL">{{ $L('账号') }}:</span><span :class="VALUE">{{ online.account }}</span></li>
                    <li :class="ROW"><span :class="LABEL">{{ $L('套餐') }}:</span><span :class="VALUE">{{ online.plan || '-' }}</span></li>
                    <li :class="ROW"><span :class="LABEL">{{ $L('使用人数') }}:</span><span :class="VALUE">{{ online.people || $L('无限制') }}</span></li>
                    <li :class="ROW"><span :class="LABEL">{{ $L('授权有效期') }}:</span><span :class="VALUE">{{ online.valid_until ? formatTime(online.valid_until) : $L('永久') }}</span></li>
                    <li :class="ROW">
                        <span :class="LABEL">{{ $L('当前状态') }}:</span>
                        <span class="inline-flex items-center gap-1.5" :class="HEALTH[health].text">
                            <i class="size-[7px] rounded-full" :class="HEALTH[health].dot" />{{ stageText(online.status) }}
                        </span>
                    </li>
                </ul>
                <div v-if="loaded && mismatch" class="mt-4 max-w-[560px] rounded-md bg-fill px-3 py-2.5 text-[12px] leading-5">
                    <div class="mb-1.5 text-text-3">{{ $L('诊断详情') }}</div>
                    <div class="flex" :class="match.sn ? 'text-text' : 'text-danger-text'"><span class="w-[72px] shrink-0 opacity-60">{{ $L('授权 SN') }}:</span><span class="break-all">{{ data.info.sn }}</span></div>
                    <div class="flex" :class="match.sn ? 'text-text' : 'text-danger-text'"><span class="w-[72px] shrink-0 opacity-60">{{ $L('当前 SN') }}:</span><span class="break-all">{{ data.doo_sn }} {{ match.sn ? '✓' : '✕' }}</span></div>
                    <div class="flex" :class="match.mac ? 'text-text' : 'text-danger-text'"><span class="w-[72px] shrink-0 opacity-60">{{ $L('授权 MAC') }}:</span><span class="break-all">{{ joinInfo(data.info.mac) }}</span></div>
                    <div class="flex" :class="match.mac ? 'text-text' : 'text-danger-text'"><span class="w-[72px] shrink-0 opacity-60">{{ $L('当前 MAC') }}:</span><span class="break-all">{{ joinInfo(data.macs) }} {{ match.mac ? '✓' : '✕' }}</span></div>
                </div>
            </template>
            <DooForm v-else :model="onlineForm">
                <DooFormItem :label="$L('邮箱')">
                    <DooInput v-model="onlineForm.email" :class="FIELD" :disabled="onlineBusy" :placeholder="$L('请输入邮箱')" @enter="sendCode">
                        <template #append>
                            <DooButton type="primary" :disabled="onlineBusy || countdown > 0" @click="sendCode">{{ sendText }}</DooButton>
                        </template>
                    </DooInput>
                </DooFormItem>
                <DooFormItem v-if="codeSent" :label="$L('邮箱验证码')">
                    <DooInput v-model="onlineForm.code" :class="FIELD" :placeholder="$L('请输入验证码')" @enter="login" />
                    <div class="mt-1 text-[12px] text-text-3">{{ $L('验证码已发送至(*)', maskedEmail) }}</div>
                </DooFormItem>
            </DooForm>
        </div>

        <!-- 离线授权：已绑在线 -->
        <div v-else-if="onlineActive" class="pb-6">
            <ul :class="INFO">
                <li :class="ROW"><span :class="LABEL">{{ $L('当前状态') }}:</span><a class="cursor-pointer text-info-text hover:underline" @click="mode = 'online'">{{ $L('已绑定在线授权') }}</a></li>
                <li :class="ROW"><span :class="LABEL">SN:</span><span :class="VALUE">{{ data.doo_sn }}</span></li>
                <li :class="ROW"><span :class="LABEL">MAC:</span><span :class="VALUE">{{ joinInfo(data.macs) }}</span></li>
            </ul>
            <DooForm v-if="rebindOpen" class="mt-4" :model="{}">
                <DooFormItem label="License">
                    <DooInput v-model="rebindLicense" type="textarea" :autosize="{minRows: 2, maxRows: 5}" :placeholder="$L('请输入License...')" />
                </DooFormItem>
            </DooForm>
        </div>

        <!-- 离线授权 -->
        <DooForm v-else class="pb-6" :model="{}">
            <DooFormItem label="License">
                <DooInput v-model="offlineLicense" type="textarea" :autosize="{minRows: 2, maxRows: 5}" :placeholder="$L('请输入License...')" />
            </DooFormItem>
            <DooFormItem>
                <div v-if="!loaded" class="text-[14px] text-text-3">{{ $L('加载中...') }}</div>
                <ul v-else-if="data.info.sn" :class="INFO">
                    <li :class="[ROW, !match.sn && 'text-danger']">
                        <span :class="LABEL">SN:</span>
                        <span class="min-w-0 flex-1 break-all">{{ data.info.sn }}</span>
                        <span class="shrink-0 rounded-full px-2 text-[12px]" :class="match.sn ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text'">{{ match.sn ? $L('匹配') : $L('不匹配') }}</span>
                    </li>
                    <li :class="[ROW, !match.mac && 'text-danger']">
                        <span :class="LABEL">MAC:</span>
                        <span class="min-w-0 flex-1 break-all">{{ joinInfo(data.info.mac) }}</span>
                        <span class="shrink-0 rounded-full px-2 text-[12px]" :class="match.mac ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text'">{{ match.mac ? $L('匹配') : $L('不匹配') }}</span>
                    </li>
                    <li :class="ROW">
                        <span :class="LABEL">{{ $L('使用人数') }}:</span>
                        <span :class="VALUE">{{ data.info.people || $L('无限制') }}（{{ $L('已使用 (*)', data.user_count) }}）</span>
                    </li>
                    <li :class="ROW"><span :class="LABEL">{{ $L('到期时间') }}:</span><span :class="VALUE">{{ data.info.expired_at || $L('永久') }}</span></li>
                    <template v-if="offlineMore">
                        <li :class="ROW"><span :class="LABEL">IP:</span><span :class="VALUE">{{ joinInfo(data.info.ip) }}</span></li>
                        <li :class="ROW"><span :class="LABEL">{{ $L('域名') }}:</span><span :class="VALUE">{{ joinInfo(data.info.domain) }}</span></li>
                        <li :class="ROW"><span :class="LABEL">{{ $L('创建时间') }}:</span><span :class="VALUE">{{ data.info.created_at }}</span></li>
                        <li :class="ROW"><span :class="LABEL">{{ $L('当前环境') }}:</span><span :class="VALUE">SN: {{ data.doo_sn }}, MAC: {{ joinInfo(data.macs) }}</span></li>
                    </template>
                    <li><a class="cursor-pointer text-[13px] text-info hover:underline" @click="offlineMore = !offlineMore">{{ offlineMore ? $L('收起') : $L('更多信息') }}</a></li>
                </ul>
            </DooFormItem>
            <DooFormItem v-if="data.error.length" :label="$L('提示')">
                <ul :class="INFO">
                    <li v-for="(tip, index) in data.error" :key="index" class="font-medium text-danger">{{ tip }}</li>
                </ul>
            </DooFormItem>
        </DooForm>

        <template #footer="{button}">
            <template v-if="mode === 'online'">
                <template v-if="onlineActive">
                    <DooButton
                        v-if="alert?.relogin"
                        type="primary"
                        :class="button.class"
                        :size="button.size"
                        :loading="onlineAction === 'relogin'"
                        :disabled="onlineBusy && onlineAction !== 'relogin'"
                        @click="confirmRelogin"
                    >
                        {{ $L('重新登录授权') }}
                    </DooButton>
                    <DooButton
                        :type="alert?.relogin ? 'default' : 'primary'"
                        :class="button.class"
                        :size="button.size"
                        :loading="onlineAction === 'logout'"
                        :disabled="onlineBusy && onlineAction !== 'logout'"
                        @click="confirmLogout"
                    >
                        {{ $L('退出在线授权') }}
                    </DooButton>
                </template>
                <template v-else>
                    <DooButton type="primary" :class="button.class" :size="button.size" :loading="onlineAction === 'login'" :disabled="onlineBusy && onlineAction !== 'login'" @click="login">{{ $L('登录授权') }}</DooButton>
                    <DooButton :class="button.class" :size="button.size" :loading="onlineAction === 'trial'" :disabled="onlineBusy && onlineAction !== 'trial'" @click="trial">{{ $L('申请试用') }}</DooButton>
                </template>
            </template>
            <template v-else-if="onlineActive">
                <DooButton v-if="!rebindOpen" type="primary" :class="button.class" :size="button.size" @click="rebindOpen = true">{{ $L('绑定离线 License') }}</DooButton>
                <template v-else>
                    <DooButton type="primary" :class="button.class" :size="button.size" :loading="offlineSaving" @click="submitRebind">{{ $L('提交') }}</DooButton>
                    <DooButton :class="button.class" :size="button.size" :disabled="offlineSaving" @click="closeRebind">{{ $L('取消') }}</DooButton>
                </template>
            </template>
            <template v-else>
                <DooButton type="primary" :class="button.class" :size="button.size" :loading="offlineSaving" @click="submitOffline">{{ $L('提交') }}</DooButton>
                <DooButton :class="button.class" :size="button.size" :disabled="offlineSaving" @click="offlineLicense = data.license">{{ $L('重置') }}</DooButton>
            </template>
        </template>

        <!-- 本机有多条可用授权时选一条 -->
        <DooModal v-model:open="candidateOpen" :title="$L('选择要使用的授权')" :width="480">
            <DooRadioGroup v-model="candidateChoice" class="w-full" vertical>
                <DooRadio
                    v-for="item in candidates"
                    :key="item.entitlement_id"
                    :value="item.entitlement_id"
                    class="rounded-(--radius-block) border px-3 py-2.5 transition-colors"
                    :class="candidateChoice === item.entitlement_id ? 'border-primary bg-primary-soft' : 'border-border'"
                >
                    <div class="flex items-center gap-2">
                        <span class="font-medium text-text">{{ item.plan || $L('授权') }}</span>
                        <span v-if="item.occupied_by_self" class="rounded-full bg-primary-soft px-2 text-[12px] text-primary">{{ $L('当前设备使用中') }}</span>
                    </div>
                    <div class="flex flex-wrap gap-x-4 text-[12px] text-text-3">
                        <span>{{ $L('使用人数') }}: {{ item.people || $L('无限制') }}</span>
                        <span>{{ $L('授权有效期') }}: {{ item.duration_type === 'fixed' ? formatTime(item.valid_until) : $L('永久') }}</span>
                    </div>
                </DooRadio>
            </DooRadioGroup>
            <template #footer>
                <DooButton @click="candidateOpen = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="candidateSubmitting" @click="confirmCandidate">{{ $L('确定授权') }}</DooButton>
            </template>
        </DooModal>
    </SettingForm>
</template>
