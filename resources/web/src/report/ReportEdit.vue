<script setup lang="ts">
/**
 * 新增 / 修改汇报（抽屉里再开一层、Electron 独立窗口共用）
 * - 新增：周报 / 日报，可往前切周期（不能超过当前周期），切换时清空并重新取模板；该周期已提交过时记下 ID，提交前确认覆盖
 * - 新增时有暂存的草稿（AI 起草的日报 / 周报）就用草稿的类型、标题、内容和汇报对象，不取模板
 * - 修改：拉详情，不能换类型、不能切周期；登记标题，AI 助手页面标签用
 * - 汇报对象不能选自己，可一键用上次的汇报对象；内容为富文本，撑满剩余高度
 * - 提交成功后重置为本周周报并重新取模板，emit saved（Electron 子窗口里不在本窗口提示成功）
 * - AI 整理汇报（AI 可用时显示）：打开 AI 助手，应用时把 Markdown 结果转成 HTML 替换内容
 */
import {onScopeDispose, reactive, ref, useTemplateRef, watch} from 'vue'
import {ChevronLeft, ChevronRight, LoaderCircle, Share, Wrench} from 'lucide-vue-next'
import {htmlPlainText} from '@/ai/assistant'
import {registerActiveEditor} from '@/ai/editor-bridge'
import {setPageName} from '@/ai/page-names'
import {get, post} from '@/api/client'
import {alertApiError, toastApiError} from '@/api/feedback'
import {RichEditor} from '@/editor'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {env} from '@/platform/env'
import {runCommand} from '@/shell/commands'
import {renderMarkdown} from '@/ui/markdown/render'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import {organizeMessages} from './ai'
import {takeReportDraft} from './draft'
import type {ReportDetail, ReportType} from './types'

const {reportId} = defineProps<{
    /** 0 为新增 */
    reportId: number
}>()

const emit = defineEmits<{
    saved: [payload: {data: unknown, msg: string}]
}>()

const user = useUserStore()
const microApps = useMicroAppStore()
const touch = useTouch()
const editor = useTemplateRef<InstanceType<typeof RichEditor>>('editor')

onScopeDispose(registerActiveEditor({
    entityType: 'report',
    entityId: () => form.id || reportId,
    fileType: () => 'document',
    getState: () => ({
        readonly: false,
        dirty: !!form.content.trim(),
        selection: editor.value?.getSelection(),
        draft_excerpt: form.content || undefined,
    }),
    applyDraft: ({content, mode, review, reason}) => {
        const res = editor.value?.applyDraft(content, mode, {review, reason}) ?? {applied: false}
        return {...res, dirty: !!form.content.trim()}
    },
}))

const form = reactive({
    /** 已有汇报的 ID（新增时为该周期已提交过的） */
    id: 0,
    sign: '',
    title: '',
    content: '',
    type: 'weekly' as ReportType,
    receive: [] as SelectKey[],
    /** 相对当前周期的偏移，上一周 / 前一天为 -1 */
    offset: 0,
})
/** 一行：宽屏标签在左，窄屏标签在上（同 DooForm 窄屏） */
const ROW = 'flex items-center gap-3 narrow:flex-col narrow:items-stretch narrow:gap-2'
const LABEL = 'w-20 shrink-0 text-text-2 narrow:w-auto narrow:font-medium'

const loading = ref(0)
const lastLoading = ref(false)

function clearCycle() {
    Object.assign(form, {id: 0, title: '', content: '', receive: []})
}

async function loadDetail(id: number) {
    loading.value++
    try {
        const {data} = await get<ReportDetail>('report/detail', {id})
        Object.assign(form, {
            id,
            title: data.title,
            content: data.content,
            type: data.type,
            receive: data.receives_user.map(({userid}) => userid),
        })
        setPageName(`report:${id}`, data.title)
    } catch (error) {
        toastApiError(error)
    } finally {
        loading.value--
    }
}

async function loadTemplate() {
    loading.value++
    try {
        const {data} = await get<{id?: number, sign: string, title: string, content: string}>('report/template', {
            type: form.type,
            offset: form.offset,
            id: reportId,
        })
        if (data.id && reportId > 0) {
            form.id = data.id
            void loadDetail(data.id)
        } else {
            Object.assign(form, {id: data.id ?? 0, sign: data.sign, title: data.title, content: data.content})
        }
    } catch (error) {
        toastApiError(error)
    } finally {
        loading.value--
    }
}

function resetNew() {
    const draft = takeReportDraft()
    if (draft) {
        Object.assign(form, {id: 0, offset: 0, ...draft, receive: [...draft.receive]})
        return
    }
    Object.assign(form, {offset: 0, type: 'weekly', receive: []})
    void loadTemplate()
}

watch(() => reportId, id => id > 0 ? void loadDetail(id) : resetNew(), {immediate: true})

function changeType(type: ReportType) {
    form.type = type
    form.offset = 0
    void loadTemplate()
}

function moveCycle(step: -1 | 1) {
    if (step > 0 && form.offset >= 0) {
        return
    }
    form.offset += step
    clearCycle()
    void loadTemplate()
}

async function useLastReceivers() {
    const timer = setTimeout(() => (lastLoading.value = true), 300)
    try {
        const {data} = await get<number[]>('report/last_submitter')
        form.receive = Array.isArray(data) ? data : []
        if (form.receive.length === 0) {
            toast.warning($L('没有上次的汇报对象'))
        }
    } catch (error) {
        toastApiError(error)
    } finally {
        clearTimeout(timer)
        lastLoading.value = false
    }
}

async function store() {
    loading.value++
    try {
        const {data, msg} = await post('report/store', {...form, receive: [...form.receive]})
        resetNew()
        if (!env.isSubWindow) {
            toast.success(msg)
        }
        emit('saved', {data, msg})
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

function submit() {
    if (reportId === 0 && form.id > 0) {
        void dialog.confirm({
            okType: 'warning',
            title: $L('覆盖提交'),
            content: $L('你已提交过此日期的报告，是否覆盖提交？'),
            onOk: () => void store(),
        })
        return
    }
    void store()
}

function organize() {
    if (!form.content.trim()) {
        toast.warning($L('请先填写汇报内容'))
        return
    }
    runCommand('ai.assistant', {
        sessionKey: 'report-edit',
        sessionRef: form.id || reportId || '',
        title: $L('AI 整理汇报'),
        placeholder: $L('补充你想强调的重点或特殊说明，AI 将在此基础上整理汇报'),
        autoSubmit: true,
        onBeforeSend: context => organizeMessages(form, context),
        onApply: ({rawOutput}) => {
            if (!rawOutput) {
                toast.warning($L('AI 未生成内容'))
                return false
            }
            const html = renderMarkdown(rawOutput).trim()
            if (!html || !htmlPlainText(html)) {
                void dialog.error($L('AI 内容解析失败，请重试'))
                return false
            }
            form.content = html
            toast.success($L('已应用整理结果'))
        },
        onAfterApply: () => {
            if (!touch.value) {
                editor.value?.focus()
            }
        },
    })
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col gap-5 p-5">
        <div :class="['shrink-0', ROW]">
            <span :class="LABEL">{{ $L('汇报类型') }}</span>
            <div class="flex items-center gap-3">
                <DooRadioGroup :model-value="form.type" type="button" @update:model-value="changeType($event as ReportType)">
                    <DooRadio value="weekly" :disabled="reportId > 0 && form.type === 'daily'">{{ $L('周报') }}</DooRadio>
                    <DooRadio value="daily" :disabled="reportId > 0 && form.type === 'weekly'">{{ $L('日报') }}</DooRadio>
                </DooRadioGroup>
                <!-- 触屏下分段按钮高 36，前后切换跟着缩到同高 -->
                <DooButtonGroup v-if="reportId === 0">
                    <DooButton
                        v-tooltip.bottom="form.type === 'weekly' ? $L('上一周') : $L('前一天')"
                        class="touch:size-9"
                        :icon="ChevronLeft"
                        @click="moveCycle(-1)"
                    />
                    <DooButton
                        v-tooltip.bottom="{content: form.type === 'weekly' ? $L('下一周') : $L('后一天'), disabled: form.offset >= 0}"
                        class="touch:size-9"
                        :icon="ChevronRight"
                        :disabled="form.offset >= 0"
                        @click="moveCycle(1)"
                    />
                </DooButtonGroup>
                <DooSpin v-if="loading > 0" class="*:text-[14px]" />
            </div>
        </div>
        <div :class="['shrink-0', ROW]">
            <span :class="LABEL">{{ $L('汇报名称') }}</span>
            <DooInput class="min-w-0 flex-1" :model-value="form.title" disabled />
        </div>
        <div :class="['shrink-0', ROW]">
            <span :class="LABEL">{{ $L('汇报对象') }}</span>
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                <UserSelect v-model="form.receive" :disabled-choice="[user.userId]" :title="$L('选择接收人')" />
                <button type="button" class="flex items-center gap-1 text-primary-text" @click="useLastReceivers">
                    <DooIcon :icon="lastLoading ? LoaderCircle : Share" :class="lastLoading && 'animate-spin'" />
                    {{ $L('使用我上次的汇报对象') }}
                </button>
            </div>
        </div>
        <div class="flex min-h-0 flex-1 gap-3 narrow:flex-col narrow:gap-2">
            <span :class="[LABEL, 'pt-1 narrow:pt-0']">{{ $L('汇报内容') }}</span>
            <div class="min-h-[200px] min-w-0 flex-1 overflow-hidden rounded-(--control-radius) border border-separator">
                <RichEditor ref="editor" v-model="form.content" />
            </div>
        </div>
        <div class="flex shrink-0 gap-3 pl-23 narrow:pl-0">
            <DooButton type="primary" size="large" :loading="loading > 0" @click="submit">{{ reportId > 0 ? $L('修改') : $L('提交') }}</DooButton>
            <DooButton v-if="microApps.assistantVisible" size="large" :icon="Wrench" @click="organize">{{ $L('AI 整理汇报') }}</DooButton>
        </div>
    </div>
</template>
