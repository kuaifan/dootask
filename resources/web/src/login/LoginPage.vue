<script setup lang="ts">
/**
 * 登录页：帐号密码登录 / 注册、扫码登录；客户端在这里设置服务器地址（SSO 登录）
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {ChevronDown, CircleCheck, Download, Globe, Lock, Mail} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {goForward} from '@/app/navigation'
import {clearCacheOnNextLaunch} from '@/app/cache'
import {signIn} from '@/app/session'
import {usePageTitle} from '@/app/title'
import {mainTitleBar} from '@/app/title-bar'
import {$L, isLanguageName, languageList, languageName} from '@/i18n'
import {appModule} from '@/platform/app'
import {isApp, isClient} from '@/platform/env'
import {apiUrl, isOfficialServer} from '@/platform/url'
import {switchLanguage} from '@/system/language'
import {useSystemStore} from '@/system/settings'
import {useVersionStore} from '@/system/version'
import {setThemeMode, themeLabel, themeMode, themeModes, type ThemeMode} from '@/system/theme'
import {dialog} from '@/ui/dialog'
import type {DropdownEntry, DropdownOption} from '@/ui/dropdown'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type {UserInfo} from '@/user/store'
import {isEmail} from '@/utils/validate'
import {
    fetchCaptcha, fetchDemoAccount, fetchRegisterSetting, loginRequest, needCaptcha, pollQrcode, type LoginType,
} from './api'
import {checkServer, needServer, saveServerUrl, savedServerUrl, toInputValue} from './server-url'
import {agreePrivacy, lastLoginEmail, privacyAgreed, rememberLoginEmail} from './storage'

type InputRef = {focus(): void}

const route = useRoute()
const system = useSystemStore()

usePageTitle(() => $L('登录'))

const mode = ref<'access' | 'qrcode'>('access')
const loginType = ref<LoginType>('login')
const loading = ref(0)
const jumping = ref(false)

const email = ref('')
const password = ref('')
const password2 = ref('')
const code = ref('')
const invite = ref('')

const emailInput = useTemplateRef<InputRef>('emailInput')
const passwordInput = useTemplateRef<InputRef>('passwordInput')
const password2Input = useTemplateRef<InputRef>('password2Input')
const codeInput = useTemplateRef<InputRef>('codeInput')

const needInvite = ref(false)
const registerEnabled = ref(false)

const serverUrl = ref('')
const serverHost = computed(() => serverUrl.value ? new URL(serverUrl.value).host : '')
const privacyShow = ref(false)

const systemAlias = computed(() => system.settings.system_alias || window.systemInfo.title || 'DooTask')
const loginLogo = computed(() => system.settings.login_logo || window.systemInfo.loginLogo || apiUrl('../images/logo.svg'))

const title = computed(() => mode.value === 'qrcode' ? $L('扫码登录') : `Welcome ${systemAlias.value}`)

const subtitle = computed(() => {
    if (mode.value === 'qrcode') {
        return $L('请使用(*)移动端扫描二维码。', systemAlias.value)
    }
    return loginType.value === 'reg' ? $L('输入您的信息以创建帐户。') : $L('输入您的凭证以访问您的帐户。')
})

const submitText = computed(() => {
    if (loginType.value === 'reg') {
        return jumping.value ? $L('注册成功...') : $L('注册')
    }
    return jumping.value ? $L('登录成功...') : $L('登录')
})

// ---- 服务器地址（客户端） ----

/** 未设置服务器时弹输入框；tip：同时提示"请设置服务器"（用户点了登录 / 扫码） */
function ensureServer(tip = false): boolean {
    if (!needServer()) {
        return true
    }
    inputServerUrl()
    if (tip) {
        toast.warning($L('请设置服务器'))
    }
    return false
}

function inputServerUrl(): void {
    if (privacyShow.value) {
        return
    }
    let value = toInputValue(serverUrl.value)
    if (!value && /^https?:$/.test(window.location.protocol) && window.location.hostname !== 'localhost') {
        value = window.location.host
    }
    void dialog.input({
        title: $L('使用 SSO 登录'),
        value,
        placeholder: $L('请输入服务器地址'),
        onOk: input => {
            if (!input.trim()) {
                return $L('请输入服务器地址')
            }
            return checkServer(input.trim()).then(saveServerUrl)
        },
    })
}

// ---- 隐私协议（App 首次启动） ----

function onPrivacy(agree: boolean): void {
    if (!agree) {
        appModule('eeui')?.goDesktop()
        return
    }
    privacyShow.value = false
    void agreePrivacy()
    ensureServer()
}

// ---- 注册设置、演示帐号 ----

async function refreshRegister(wantRegister = route.query['type'] === 'reg'): Promise<void> {
    if (needServer()) {
        registerEnabled.value = false
        loginType.value = 'login'
        return
    }
    try {
        const setting = await fetchRegisterSetting()
        needInvite.value = setting.needInvite
        registerEnabled.value = setting.enabled
    } catch {
        needInvite.value = false
        registerEnabled.value = false
    }
    loginType.value = wantRegister && registerEnabled.value ? 'reg' : 'login'
}

async function fillDemoAccount(): Promise<void> {
    if (needServer()) {
        return
    }
    const demo = await fetchDemoAccount().catch(() => null)
    if (demo) {
        email.value = demo.account
        password.value = demo.password
    }
}

// ---- 图形验证码 ----

const codeNeed = ref(false)
const codeKey = ref('')
const codeImage = ref('')
const codeLoading = ref(false)
let codePending = false

async function refreshCaptcha(): Promise<void> {
    if (codePending) {
        return
    }
    codePending = true
    // 很快返回时不闪加载圈
    const timer = setTimeout(() => codeLoading.value = true, 600)
    try {
        const captcha = await fetchCaptcha()
        codeKey.value = captcha.key
        codeImage.value = captcha.img
    } catch {
        codeImage.value = 'error'
    } finally {
        clearTimeout(timer)
        codePending = false
        codeLoading.value = false
    }
}

async function onEmailBlur(): Promise<void> {
    if (loginType.value !== 'login' || !email.value || needServer()) {
        codeNeed.value = false
        return
    }
    loading.value++
    try {
        codeNeed.value = await needCaptcha(email.value)
        if (codeNeed.value) {
            void refreshCaptcha()
        }
    } finally {
        loading.value--
    }
}

// ---- 扫码登录 ----

const qrcodeValue = ref('')
const qrcodeImage = ref('')
let qrcodePolling = false

function randomCode(length: number): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    return Array.from(crypto.getRandomValues(new Uint8Array(length)), n => chars[n % chars.length]).join('')
}

function refreshQrcode(): void {
    if (mode.value === 'qrcode') {
        qrcodeValue.value = randomCode(32)
    }
}

watch(qrcodeValue, async value => {
    const {toDataURL} = await import('qrcode')
    qrcodeImage.value = await toDataURL(apiUrl(`../login?qrcode=${value}`), {width: 200, margin: 2})
})

watch(mode, refreshQrcode)

function switchMode(): void {
    if (ensureServer(true)) {
        mode.value = mode.value === 'qrcode' ? 'access' : 'qrcode'
    }
}

async function pollQrcodeStatus(): Promise<void> {
    if (mode.value !== 'qrcode' || !qrcodeValue.value || qrcodePolling || jumping.value) {
        return
    }
    qrcodePolling = true
    try {
        await finishLogin(await pollQrcode(qrcodeValue.value))
    } catch {
        // 还没扫码确认
    } finally {
        qrcodePolling = false
    }
}

// 内容区高度变化（扫码 / 帐号、登录 / 注册、出现验证码……）一律从旧高度过渡到新高度；
// ResizeObserver 在布局后、绘制前回调，此时起动画不会先闪一帧新高度
const PANE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
const panes = useTemplateRef<HTMLElement>('panes')
const paneBody = useTemplateRef<HTMLElement>('paneBody')
let paneHeight = 0
const paneObserver = new ResizeObserver(() => {
    const box = panes.value
    const body = paneBody.value
    if (!box || !body) {
        return
    }
    const to = body.offsetHeight
    if (paneHeight && to !== paneHeight) {
        // 上一段还没放完就接着从当前高度起
        const running = box.getAnimations()
        const from = running.length ? box.offsetHeight : paneHeight
        running.forEach(item => item.cancel())
        box.animate([{height: `${from}px`}, {height: `${to}px`}], {duration: 240, easing: PANE_EASING})
    }
    paneHeight = to
})
onMounted(() => paneBody.value && paneObserver.observe(paneBody.value))
onBeforeUnmount(() => paneObserver.disconnect())

// 扫码 / 帐号切换时新的一块从右侧滑入
watch(mode, () => {
    paneBody.value?.firstElementChild?.animate(
        [{translate: '48px 0', opacity: 0}, {translate: '0 0', opacity: 1}],
        {duration: 180, easing: PANE_EASING},
    )
}, {flush: 'post'})

// ---- 登录 / 注册 ----

async function finishLogin(info: UserInfo): Promise<void> {
    await signIn(info)
    jumping.value = true
    const from = route.query['from']
    if (typeof from === 'string' && from) {
        // 整页跳回原地址，下次启动再清一次缓存，丢掉跳转前可能延迟写入的旧数据
        await clearCacheOnNextLaunch('login')
        window.location.replace(decodeURIComponent(from))
    } else {
        goForward({name: 'manage-dashboard'}, true)
    }
}

function warn(text: string, input: InputRef | null): void {
    toast.warning(text)
    input?.focus()
}

async function submit(): Promise<void> {
    if (loading.value > 0 || jumping.value || !ensureServer(true)) {
        return
    }
    email.value = email.value.trim()
    password.value = password.value.trim()
    password2.value = password2.value.trim()
    code.value = code.value.trim()
    invite.value = invite.value.trim()
    const register = loginType.value === 'reg'
    if (register && !isEmail(email.value)) {
        return warn($L('请输入正确的邮箱地址'), emailInput.value)
    }
    if (!email.value) {
        return warn($L('请输入帐号'), emailInput.value)
    }
    if (!password.value) {
        return warn($L('请输入密码'), passwordInput.value)
    }
    if (register && password.value !== password2.value) {
        return warn($L('确认密码输入不一致'), password2Input.value)
    }
    loading.value++
    try {
        const info = await loginRequest({
            type: loginType.value,
            email: email.value,
            password: password.value,
            code: code.value,
            code_key: codeKey.value,
            invite: invite.value,
        })
        void rememberLoginEmail(email.value)
        codeNeed.value = false
        await finishLogin(info)
    } catch (error) {
        if (!(error instanceof ApiError)) {
            throw error
        }
        if (error.handled) {
            return
        }
        const reason = (error.data as {code?: string} | null)?.code
        if (reason === 'email') {
            loginType.value = 'login'
            void dialog.warning(error.message)
        } else {
            void dialog.error({content: error.message, onOk: () => codeInput.value?.focus()})
        }
        if (reason === 'need') {
            codeNeed.value = true
            void refreshCaptcha()
        }
    } finally {
        loading.value--
    }
}

function forgotPassword(): void {
    void dialog.warning($L('请联系管理员！'))
}

// ---- 左下角设置 ----

const settingMenu = computed<DropdownEntry[]>(() => [
    {
        label: $L('主题皮肤'),
        children: themeModes.map(value => ({label: themeLabel(value), command: `theme:${value}`, checked: themeMode.value === value})),
    },
    {
        label: languageList[languageName],
        divided: true,
        children: Object.entries(languageList).map(([value, label]) => ({label, command: `language:${value}`, checked: languageName === value})),
    },
])

function onSettingMenu(command: DropdownOption['command']): void {
    const [type, value] = String(command).split(':')
    if (type === 'theme') {
        setThemeMode(value as ThemeMode)
    } else if (isLanguageName(value) && value !== languageName) {
        void switchLanguage(value)
    }
}

// ---- 右下角链接 ----

const showSso = isClient
const version = useVersionStore()
const touch = useTouch()
// 下载地址只在浏览器里取，这里再排除触屏设备
const showDownload = computed(() => !touch.value && !!version.clientDownloadUrl)
const showPrivacyLink = computed(() => isApp && isOfficialServer())

// ---- 生命周期 ----

let pollTimer: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
    pollTimer = setInterval(pollQrcodeStatus, 2000)
    if (!needServer()) {
        void system.load().catch(() => undefined)
    }
    void refreshRegister()
    void fillDemoAccount()
    const [savedEmail, agreed, saved] = await Promise.all([lastLoginEmail(), privacyAgreed(), savedServerUrl()])
    email.value ||= savedEmail
    serverUrl.value = saved
    privacyShow.value = isApp && !agreed
    if (isClient) {
        ensureServer()
    } else if (saved) {
        // 网页版用当前站点，清掉客户端遗留的服务器地址
        void saveServerUrl('')
    }
})

onBeforeUnmount(() => clearInterval(pollTimer))

watch(() => route.query['type'], type => {
    if (route.name === 'login') {
        void refreshRegister(type === 'reg')
    }
})
</script>

<template>
    <div class="flex h-dvh items-center justify-center bg-bg">
        <!-- Electron 主窗口隐藏系统标题栏时，顶上一条拖动窗口 -->
        <div v-if="mainTitleBar" class="titlebar-drag fixed inset-x-0 top-0 h-8" />
        <div class="flex max-h-full w-full flex-col items-center overflow-auto py-8 narrow:pt-0 narrow:pb-[110px]">
            <div
                class="size-[84px] shrink-0 bg-contain bg-center bg-no-repeat narrow:mt-6 narrow:size-[76px]"
                :style="{backgroundImage: `url(${loginLogo})`}"
            />
            <div
                class="relative mt-9 w-[400px] max-w-[90%] shrink-0 overflow-hidden rounded-[12px] bg-surface shadow-card
                    narrow:mt-0 narrow:w-full narrow:max-w-[460px] narrow:bg-transparent narrow:shadow-none"
            >
                <div class="absolute top-1 right-1 z-1 overflow-hidden rounded-[8px] narrow:hidden">
                    <div
                        class="size-20 translate-x-10 -translate-y-10 rotate-45 cursor-pointer overflow-hidden bg-primary/80 transition-colors duration-300 hover:bg-primary"
                        @click="switchMode"
                    >
                        <span
                            v-tooltip.left="mode === 'qrcode' ? $L('帐号登录') : $L('扫码登录')"
                            class="absolute -bottom-5 left-4 flex size-[50px] -rotate-45 items-start justify-start text-on-accent"
                        >
                            <svg v-if="mode === 'qrcode'" class="mt-[3px] ml-[13px] size-8" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M23 16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h18a2 2 0 0 1 2 2v12ZM21 4H3v9h18V4ZM3 15v1h18v-1H3Zm3 6a1 1 0 0 1 1-1h10a1 1 0 1 1 0 2H7a1 1 0 0 1-1-1Z" fill="currentColor" /></svg>
                            <svg v-else class="mt-[3px] ml-[13px] size-8" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 7.5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1Z" fill="currentColor" /><path d="M4.5 2.5c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2h7c1.1 0 2-.9 2-2v-7c0-1.1-.9-2-2-2h-7Zm0 2h7v7h-7v-7ZM11 16a1 1 0 1 1 2 0 1 1 0 0 1-2 0Zm0 3.5a1 1 0 1 1 2 0v1a1 1 0 1 1-2 0v-1Zm4-7.5a1 1 0 1 1 2 0 1 1 0 0 1-2 0Zm3.5 0a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1ZM15 17c0-1.1.9-2 2-2h2.5c1.1 0 2 .9 2 2v2.5c0 1.1-.9 2-2 2H17c-1.1 0-2-.9-2-2V17Zm4.5 0H17v2.5h2.5V17Zm-15-2c-1.1 0-2 .9-2 2v2.5c0 1.1.9 2 2 2H7c1.1 0 2-.9 2-2V17c0-1.1-.9-2-2-2H4.5Zm0 2H7v2.5H4.5V17ZM15 4.5c0-1.1.9-2 2-2h2.5c1.1 0 2 .9 2 2V7c0 1.1-.9 2-2 2H17c-1.1 0-2-.9-2-2V4.5Zm4.5 0H17V7h2.5V4.5Z" fill="currentColor" /></svg>
                        </span>
                    </div>
                </div>

                <div class="mt-[46px] text-center text-2xl font-semibold narrow:text-[26px] [@media(max-height:720px)]:mt-4">{{ title }}</div>
                <div class="mt-3 px-3 text-center text-sm text-text-4 narrow:mt-1">{{ subtitle }}</div>

                <!-- 只渲染当前一块，不走离场动画，避免中间空一帧；内层高度变化由 paneObserver 做过渡 -->
                <div ref="panes" class="overflow-hidden">
                    <div ref="paneBody" class="flow-root">
                        <div v-if="mode === 'qrcode'" class="mx-auto mt-[50px] mb-[51px] flex w-fit items-center justify-center" @click="refreshQrcode">
                            <img v-if="qrcodeImage" :src="qrcodeImage" width="200" height="200" alt="">
                            <div v-else class="size-[200px]" />
                        </div>
                        <div
                            v-else
                            class="mx-10 mt-[26px] mb-[30px] *:mt-[26px] narrow:mx-9 narrow:my-5 [@media(max-height:720px)]:*:mt-3.5 narrow:[@media(max-height:720px)]:my-3"
                        >
                            <DooInput
                                v-if="isClient && serverUrl"
                                :model-value="serverHost"
                                size="large"
                                readonly
                                clearable
                                @clear="saveServerUrl('')"
                            >
                                <template #prefix><DooIcon :icon="Globe" /></template>
                            </DooInput>

                            <DooInput
                                ref="emailInput"
                                v-model="email"
                                :placeholder="$L('输入您的电子邮件')"
                                type="email"
                                size="large"
                                clearable
                                @enter="submit"
                                @blur="onEmailBlur"
                            >
                                <template #prefix><DooIcon :icon="Mail" /></template>
                            </DooInput>

                            <DooInput
                                ref="passwordInput"
                                v-model="password"
                                :placeholder="$L('输入您的密码')"
                                type="password"
                                size="large"
                                clearable
                                @enter="submit"
                            >
                                <template #prefix><DooIcon :icon="Lock" /></template>
                            </DooInput>

                            <DooInput
                                v-if="loginType === 'reg'"
                                ref="password2Input"
                                v-model="password2"
                                :placeholder="$L('输入确认密码')"
                                type="password"
                                size="large"
                                clearable
                                @enter="submit"
                            >
                                <template #prefix><DooIcon :icon="Lock" /></template>
                            </DooInput>

                            <DooInput
                                v-if="loginType === 'reg' && needInvite"
                                v-model="invite"
                                :placeholder="$L('请输入注册邀请码')"
                                size="large"
                                clearable
                                @enter="submit"
                            >
                                <template #prepend>{{ $L('邀请码') }}</template>
                            </DooInput>

                            <DooInput
                                v-if="loginType === 'login' && codeNeed"
                                ref="codeInput"
                                v-model="code"
                                :placeholder="$L('输入图形验证码')"
                                size="large"
                                clearable
                                @enter="submit"
                            >
                                <template #prefix><DooIcon :icon="CircleCheck" /></template>
                                <template #append>
                                    <button type="button" class="flex items-center overflow-hidden" @click="refreshCaptcha">
                                        <DooSpin v-if="codeLoading" class="mx-5" />
                                        <span v-else-if="codeImage === 'error'" class="mx-5 text-[13px] text-text-3">{{ $L('加载失败') }}</span>
                                        <img v-else-if="codeImage" :src="codeImage" class="h-full min-w-[60px]" alt="">
                                    </button>
                                </template>
                            </DooInput>

                            <DooButton type="primary" size="large" block :loading="loading > 0 || jumping" @click="submit">{{ submitText }}</DooButton>

                            <div v-if="loginType === 'reg'" class="text-text-4">
                                {{ $L('已经有帐号？') }} <a @click="loginType = 'login'">{{ $L('登录帐号') }}</a>
                            </div>
                            <!-- 注册设置是异步拉的：这一行始终占位，没开放注册时只隐藏文字，拉到后卡片不变高 -->
                            <div v-else class="text-text-4" :class="!registerEnabled && 'invisible'">
                                {{ $L('还没有帐号？') }} <a @click="loginType = 'reg'">{{ $L('注册帐号') }}</a>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="mt-[18px] flex w-[388px] max-w-[90%] items-center narrow:mt-2 narrow:w-full narrow:max-w-[460px] narrow:px-9">
                <DooDropdown :items="settingMenu" @command="onSettingMenu">
                    <div class="flex shrink-0 cursor-pointer items-center text-text-2">
                        {{ $L('设置') }}
                        <DooIcon :icon="ChevronDown" class="mt-px ml-[3px] scale-80 text-xs" />
                    </div>
                </DooDropdown>
                <div class="flex-1 pl-6 text-right text-text-4">
                    {{ $L('忘记密码了？') }} <a @click="forgotPassword">{{ $L('重置密码') }}</a>
                </div>
            </div>
        </div>

        <div
            class="absolute right-[26px] bottom-[22px] z-1 mb-(--safe-bottom) flex flex-col items-end
                narrow:right-auto narrow:bottom-5 narrow:left-1/2 narrow:-translate-x-1/2 narrow:items-center"
        >
            <a
                v-if="showSso"
                class="my-1 inline-block h-8 rounded-[4px] bg-primary px-[15px] text-sm leading-8 text-on-accent! hover:opacity-90
                    narrow:bg-transparent narrow:text-text-2! [@media(max-height:720px)]:h-6 [@media(max-height:720px)]:leading-6"
                @click="inputServerUrl"
            >{{ $L('使用 SSO 登录') }}</a>
            <a
                v-if="showDownload"
                class="my-1 inline-flex h-8 items-center gap-1 rounded-[4px] bg-primary px-[15px] text-sm leading-8 text-on-accent! hover:opacity-90
                    narrow:bg-transparent narrow:text-text-2! [@media(max-height:720px)]:h-6 [@media(max-height:720px)]:leading-6"
                target="_blank"
                :href="version.clientDownloadUrl"
            ><Download class="size-4" />{{ $L('客户端下载') }}</a>
            <a
                v-if="showPrivacyLink"
                class="my-1 inline-block h-8 rounded-[4px] bg-primary px-[15px] text-sm leading-8 text-on-accent! hover:opacity-90
                    narrow:bg-transparent narrow:text-text-2! [@media(max-height:720px)]:h-6 [@media(max-height:720px)]:leading-6"
                target="_blank"
                :href="apiUrl('privacy')"
            >《{{ $L('隐私政策') }}》</a>
        </div>

        <DooModal v-model:open="privacyShow" :title="$L('隐私协议')" :closable="false">
            <div class="mb-3 text-base leading-[26px]">
                <div>{{ $L('欢迎使用本软件！') }}</div>
                <p class="indent-8">
                    {{ $L('在您使用本软件前，请您认真阅读并了解相应的') }}<a target="_blank" :href="apiUrl('privacy')">《{{ $L('隐私政策') }}》</a>,
                    {{ $L('以了解我们的服务内容和您相关个人信息的处理规则。') }}{{ $L('我们将严格的按照隐私服务协议为您提供服务，保护您的个人信息。') }}
                </p>
            </div>
            <template #footer>
                <DooButton @click="onPrivacy(false)">{{ $L('不同意') }}</DooButton>
                <DooButton type="primary" @click="onPrivacy(true)">{{ $L('同意') }}</DooButton>
            </template>
        </DooModal>
    </div>
</template>
