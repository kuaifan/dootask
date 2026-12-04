<script setup lang="ts">
/**
 * 系统更新（设置子页 system-update，管理员）
 * - 检查视图：进入先看有没有进行中的更新（有就直接进进度视图），再检查新版本；不支持在线更新时说明原因和命令
 * - 进度视图：9 个阶段 + 实时日志，每 2 秒轮询；服务重启期间请求失败属正常，提示等待恢复；结束后补拉剩余日志
 * - 立即更新要输入登录密码确认；更新成功清掉菜单上的新版本红点
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {Check, LoaderCircle, X} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {reloadPage} from '@/platform/page'
import {useVersionStore} from '@/system/version'
import type DooInput from '@/ui/DooInput.vue'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {dayjs} from '@/utils/dayjs'
import SettingForm from './SettingForm.vue'
import {
    fetchUpdateCheck,
    fetchUpdateStatus,
    rollbackCommand,
    stageLabel,
    stageState,
    startUpdate,
    taskDuration,
    UPDATE_STAGES,
    unsupportedReason,
    type UpdateCheck,
    type UpdateStatusResult,
    type UpdateTask,
} from './system-update'

const POLL_INTERVAL = 2000

const version = useVersionStore()
const touch = useTouch()
const logEl = useTemplateRef<HTMLElement>('log')
const passwordInput = useTemplateRef<InstanceType<typeof DooInput>>('passwordInput')

const info = ref<UpdateCheck | null>(null)
// 进页面先查更新状态，期间也算检查中
const checking = ref(true)
const lastFailed = ref<UpdateTask | null>(null)
const currentVersion = ref(window.systemInfo.version)

const taskMode = ref(false)
const task = ref<UpdateTask>({})
const taskLog = ref('')
const pollFailed = ref(false)
const now = ref(Date.now())
let taskId = ''
let taskOffset = 0
let pollTimer: ReturnType<typeof setTimeout> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined

const confirmOpen = ref(false)
const password = ref('')
const starting = ref(false)

const reason = computed(() => unsupportedReason(info.value?.reason))
const duration = computed(() => taskDuration(task.value, Math.floor(now.value / 1000)))
const checkedTime = computed(() => info.value?.checked_at ? dayjs.unix(info.value.checked_at).format('YYYY-MM-DD HH:mm:ss') : '')
const canUpdate = computed(() => !!info.value?.supported && info.value.has_update && !info.value.has_local_changes)

const checkTitle = computed(() => {
    if (!info.value) {
        return checking.value ? $L('正在检查更新...') : $L('检查更新失败')
    }
    if (!info.value.supported) {
        return $L('暂不支持在线更新')
    }
    return info.value.has_update ? $L('发现系统新版本') : $L('系统已是最新版本')
})
const checkTone = computed(() => info.value?.supported && info.value.has_update ? 'text-primary' : 'text-text')

const taskTitle = computed(() => {
    switch (task.value.status) {
        case 'success': return $L('系统更新完成')
        case 'failed': return $L('系统更新失败')
        default: return $L('系统更新中...')
    }
})
const taskTone = computed(() => {
    switch (task.value.status) {
        case 'success': return 'text-primary'
        case 'failed': return 'text-danger'
        default: return 'text-text'
    }
})

onMounted(async () => {
    const state = await fetchUpdateStatus(0).catch(() => null)
    if (state?.status === 'running') {
        enterTask(state.id)
        applyStatus(state)
        poll()
        return
    }
    if (state?.status === 'failed') {
        lastFailed.value = state
    }
    void check(false)
})

onBeforeUnmount(stopTask)

async function check(force: boolean) {
    checking.value = true
    try {
        info.value = await fetchUpdateCheck(force)
        currentVersion.value = info.value.current_version || currentVersion.value
        version.systemNewVersion = info.value.has_update ? String(info.value.latest_version ?? '') : ''
    } catch (error) {
        alertApiError(error)
    } finally {
        checking.value = false
    }
}

function enterTask(id: string | undefined) {
    clearInterval(clockTimer)
    clockTimer = setInterval(() => now.value = Date.now(), 1000)
    now.value = Date.now()
    taskMode.value = true
    taskId = id ?? ''
    taskLog.value = ''
    taskOffset = 0
    pollFailed.value = false
}

function stopTask() {
    clearTimeout(pollTimer)
    clearInterval(clockTimer)
}

function applyStatus(state: UpdateStatusResult) {
    // 新一次更新的状态文件还没写入时返回的是上一次的结果，忽略
    if (taskId && state.id && state.id !== taskId) {
        return
    }
    const {log, offset, ...rest} = state
    task.value = {...task.value, ...rest}
    if (log) {
        taskLog.value += log
        void nextTick(() => {
            if (logEl.value) {
                logEl.value.scrollTop = logEl.value.scrollHeight
            }
        })
    }
    taskOffset = offset || taskOffset
    if (state.status === 'success') {
        version.systemNewVersion = ''
    }
    if (state.current_version) {
        currentVersion.value = state.current_version
    }
}

function poll() {
    clearTimeout(pollTimer)
    pollTimer = setTimeout(async () => {
        try {
            applyStatus(await fetchUpdateStatus(taskOffset))
            pollFailed.value = false
        } catch {
            pollFailed.value = true
        }
        if (task.value.status === 'running') {
            poll()
        } else {
            clearInterval(clockTimer)
            if (taskOffset > 0) {
                fetchUpdateStatus(taskOffset).then(applyStatus).catch(() => {})
            }
        }
    }, POLL_INTERVAL)
}

function viewLastTask() {
    const last = lastFailed.value
    if (!last) {
        return
    }
    enterTask(last.id)
    clearInterval(clockTimer)
    task.value = {...last}
    fetchUpdateStatus(0).then(applyStatus).catch(() => {})
}

function backToCheck() {
    stopTask()
    taskMode.value = false
    task.value = {}
    void check(false)
}

watch(confirmOpen, value => {
    if (value) {
        password.value = ''
    }
})

function onConfirmOpened() {
    // 触屏不自动聚焦，避免一打开就弹软键盘
    if (!touch.value) {
        passwordInput.value?.focus()
    }
}

async function start() {
    if (starting.value) {
        return
    }
    if (!password.value) {
        toast.warning($L('请输入登录密码'))
        return
    }
    starting.value = true
    try {
        const data = await startUpdate(password.value, info.value?.latest_version ?? '')
        confirmOpen.value = false
        lastFailed.value = null
        enterTask(data.id)
        task.value = {
            status: 'running',
            stage: 'preparing',
            from_version: data.from_version,
            to_version: data.to_version,
            started_at: Math.floor(Date.now() / 1000),
        }
        poll()
    } catch (error) {
        alertApiError(error)
    } finally {
        starting.value = false
    }
}

function reload() {
    reloadPage()
}

const NOTICE = 'rounded-md px-3.5 py-2.5 text-[13px] leading-[1.7]'
const NOTICE_TITLE = 'font-medium'
const PANEL = 'flex min-h-60 flex-1 flex-col overflow-hidden rounded-lg bg-fill'
const PANEL_HEAD = 'shrink-0 px-[18px] py-3 text-[13px] text-text-3'

const DOT: Record<string, string> = {
    finish: 'border-primary bg-primary text-on-accent',
    process: 'border-primary text-primary',
    error: 'border-danger bg-danger text-on-accent',
    wait: 'border-border text-text-4',
}
</script>

<template>
    <SettingForm :hide-footer="taskMode && task.status === 'running'">
        <div class="flex min-h-full flex-col gap-4 pb-6">
            <!-- 进度视图 -->
            <template v-if="taskMode">
                <div>
                    <h2 class="text-[18px] font-medium" :class="taskTone">{{ taskTitle }}</h2>
                    <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-3">
                        <span v-if="task.from_version && task.to_version">v{{ task.from_version }} → v{{ task.to_version }}</span>
                        <span v-if="duration">{{ $L('用时 (*)', duration) }}</span>
                    </div>
                </div>

                <ul :class="windowState.portrait ? 'grid grid-cols-2 gap-3' : 'flex'">
                    <li
                        v-for="(stage, index) in UPDATE_STAGES"
                        :key="stage"
                        class="relative flex items-center gap-2"
                        :class="!windowState.portrait && 'flex-1 flex-col text-center'"
                    >
                        <span
                            v-if="!windowState.portrait && index > 0"
                            class="absolute top-[11px] right-[calc(50%+15px)] left-[calc(-50%+15px)] h-0.5"
                            :class="stageState(stage, task) === 'wait' ? 'bg-border' : 'bg-primary'"
                        />
                        <span class="flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 text-[14px]" :class="DOT[stageState(stage, task)]">
                            <DooIcon v-if="stageState(stage, task) === 'process'" class="animate-spin-slow" :icon="LoaderCircle" />
                            <DooIcon v-else-if="stageState(stage, task) === 'finish'" :icon="Check" />
                            <DooIcon v-else-if="stageState(stage, task) === 'error'" :icon="X" />
                        </span>
                        <span class="text-[12px]" :class="stageState(stage, task) === 'wait' ? 'text-text-3' : 'text-text'">{{ stageLabel(stage) }}</span>
                    </li>
                </ul>

                <div v-if="task.status === 'running' && pollFailed" :class="[NOTICE, 'bg-warning-soft text-text']">{{ $L('服务重启中，正在等待恢复...') }}</div>
                <div v-else-if="task.status === 'success'" :class="[NOTICE, 'bg-primary-soft text-text']">
                    {{ $L('系统已更新到 v(*)，请刷新页面以使用新版本', task.to_version || task.current_version || '') }}
                </div>
                <div v-else-if="task.status === 'failed'" :class="[NOTICE, 'bg-danger-soft text-text']">
                    <div v-if="task.error" :class="[NOTICE_TITLE, 'text-danger']">{{ task.error }}</div>
                    <div v-if="task.backup_file">{{ $L('更新前的数据库备份：(*)', task.backup_file) }}</div>
                    <div>{{ $L('请根据日志在服务器上处理，必要时执行 (*) 回滚代码后重新更新', rollbackCommand(task)) }}</div>
                </div>

                <div :class="PANEL">
                    <div :class="PANEL_HEAD">{{ $L('更新日志') }}</div>
                    <pre ref="log" class="min-h-0 flex-1 overflow-auto px-[18px] pb-4 font-mono text-[12px] leading-normal break-all whitespace-pre-wrap text-text">{{ taskLog || $L('等待日志输出...') }}</pre>
                </div>
            </template>

            <!-- 检查视图 -->
            <template v-else>
                <div>
                    <h2 class="text-[18px] font-medium" :class="checkTone">{{ checkTitle }}</h2>
                    <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-3">
                        <span v-if="info?.has_update">v{{ currentVersion }} → v{{ info.latest_version }}</span>
                        <span v-else>{{ $L('当前版本') }} v{{ currentVersion }}</span>
                        <span v-if="checkedTime">{{ $L('上次检查：(*)', checkedTime) }}</span>
                    </div>
                </div>

                <div v-if="lastFailed" :class="[NOTICE, 'bg-danger-soft text-text']">
                    <div :class="[NOTICE_TITLE, 'text-danger']">{{ $L('上次系统更新失败') }}</div>
                    <div>
                        <span v-if="lastFailed.error" class="mr-2">{{ lastFailed.error }}</span>
                        <a class="cursor-pointer text-primary hover:underline" @click="viewLastTask">{{ $L('查看日志') }}</a>
                    </div>
                </div>

                <div v-if="info && !info.supported" :class="[NOTICE, 'bg-warning-soft text-text']">
                    <div :class="NOTICE_TITLE">{{ reason.title }}</div>
                    <div>{{ reason.hint }}</div>
                </div>

                <template v-else-if="info?.has_update">
                    <div v-if="info.has_local_changes" :class="[NOTICE, 'bg-danger-soft text-text']">
                        <div :class="[NOTICE_TITLE, 'text-danger']">{{ $L('服务器存在本地修改，无法在线更新') }}</div>
                        <div>{{ $L('请在服务器上处理本地修改后，执行 (*) 更新系统', './cmd update') }}</div>
                    </div>
                    <div v-else :class="[NOTICE, 'bg-warning-soft text-text']">
                        <div>{{ $L('更新期间系统将暂停服务（通常 1~3 分钟），所有在线成员会短暂断开连接') }}</div>
                        <div>{{ info.has_db_changes ? $L('更新前将自动备份数据库（本次更新包含数据库变更）') : $L('更新前将自动备份数据库') }}</div>
                    </div>
                    <div :class="PANEL">
                        <div :class="PANEL_HEAD">{{ $L('更新内容') }}</div>
                        <div class="min-h-0 flex-1 overflow-auto px-[18px] pb-4">
                            <MarkdownView v-if="info.changelog" class="bg-transparent!" :text="info.changelog" />
                            <div v-else class="text-[13px] text-text-3">{{ $L('暂无更新介绍！') }}</div>
                        </div>
                    </div>
                </template>
            </template>
        </div>

        <template #footer="{button}">
            <template v-if="taskMode">
                <DooButton v-if="task.status === 'success'" type="primary" :class="button.class" :size="button.size" @click="reload">{{ $L('刷新页面') }}</DooButton>
                <DooButton :class="button.class" :size="button.size" @click="backToCheck">{{ $L('返回') }}</DooButton>
            </template>
            <template v-else>
                <DooButton v-if="canUpdate" type="primary" :class="button.class" :size="button.size" :disabled="checking" @click="confirmOpen = true">{{ $L('立即更新系统') }}</DooButton>
                <DooButton :class="button.class" :size="button.size" :loading="checking" @click="check(true)">{{ $L('检查更新') }}</DooButton>
            </template>
        </template>

        <DooModal v-model:open="confirmOpen" :title="$L('更新系统')" @opened="onConfirmOpened" @enter="start">
            <p class="mb-3 text-text">{{ $L('更新期间系统将暂停服务（通常 1~3 分钟），所有在线成员会短暂断开连接。更新前会自动备份数据库。确定立即更新吗？') }}</p>
            <DooInput ref="passwordInput" v-model="password" type="password" :placeholder="$L('请输入登录密码')" />
            <template #footer>
                <DooButton @click="confirmOpen = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="starting" @click="start">{{ $L('立即更新') }}</DooButton>
            </template>
        </DooModal>
    </SettingForm>
</template>
