<script setup lang="ts">
/**
 * 汇报详情（抽屉里再开一层、Electron 独立窗口、分享链接页共用）
 * - target 为数字时按 ID 查看（自己打开：标记已读后拉详情），为字符串时按分享码查看（显示分享人）
 * - initial 是列表里已有的那一行，详情回来前先显示标题和人员
 * - 正文可选中，点图片打开图片查看器（列表为正文里的全部图片）
 * - AI 分析（AI 可用时显示）：显示已保存的分析；生成 / 重新分析打开 AI 助手，保存调 report/analysave
 * - 按 ID 查看时登记标题，AI 助手页面标签用
 */
import {computed, ref, shallowRef, watch} from 'vue'
import {htmlPlainText} from '@/ai/assistant'
import {setPageName} from '@/ai/page-names'
import {get, post} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {contentImages} from '@/editor/content'
import '@/editor/content.css'
import {previewImage} from '@/dialog/message-file'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {runCommand} from '@/shell/commands'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {toast} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import {dayjs} from '@/utils/dayjs'
import {analysisMessages} from './ai'
import type {ReportAnalysis, ReportDetail, ReportItem} from './types'

const {target, initial} = defineProps<{
    /** 汇报 ID（查看）或分享码（分享） */
    target: number | string
    initial?: ReportItem
}>()

const user = useUserStore()
const basic = useUserBasicStore()
const microApps = useMicroAppStore()

const detail = shallowRef<ReportDetail | null>(null)
const analysis = ref<ReportAnalysis | null>(null)
const loading = ref(0)
const saving = ref(false)
const contentEl = ref<HTMLElement>()

const shown = computed<Partial<ReportDetail>>(() => detail.value ?? initial ?? {})
const share = computed(() => typeof target === 'string')

async function load() {
    detail.value = null
    analysis.value = null
    loading.value++
    try {
        if (!share.value) {
            await post('report/read', {ids: [target]}).catch(error => console.warn('[report]', error))
        }
        const {data} = await get<ReportDetail>('report/detail', share.value ? {code: target} : {id: target})
        detail.value = data
        analysis.value = data.ai_analysis ?? null
        if (!share.value) {
            setPageName(`report:${target}`, data.title)
        }
    } catch (error) {
        toastApiError(error)
    } finally {
        loading.value--
    }
}

watch(() => target, load, {immediate: true})

function onContentClick(event: MouseEvent) {
    const img = event.target
    if (img instanceof HTMLImageElement && img.src) {
        previewImage(img.getAttribute('src') ?? img.src, contentImages(contentEl.value?.innerHTML ?? ''))
    }
}

function userName(userid: number): string {
    return basic.request(userid)?.nickname ?? ''
}

function analyze() {
    const report = detail.value
    if (saving.value || !report) {
        return
    }
    if (!htmlPlainText(report.content)) {
        toast.warning($L('汇报内容为空，无法分析'))
        return
    }
    runCommand('ai.assistant', {
        sessionKey: 'report-analysis',
        sessionRef: report.id,
        title: $L('AI 汇报分析'),
        placeholder: $L('补充你想聚焦的风险、成果或建议，留空直接生成分析'),
        autoSubmit: true,
        applyButtonText: $L('保存分析'),
        onBeforeSend: context => analysisMessages({
            title: report.title,
            type: report.type,
            sign: report.sign,
            created_at: report.created_at,
            submitter: userName(report.userid),
            receivers: report.receives_user.map(item => item.nickname || userName(item.userid)).filter(Boolean),
            viewer: user.info.nickname ?? '',
            viewerRole: user.info.identity?.join('/') ?? '',
            content: report.content,
            previous: analysis.value?.text,
        }, context),
        onApply: ({rawOutput, model}) => saveAnalysis(report.id, rawOutput.trim(), model),
    })
}

async function saveAnalysis(id: number, text: string, model: string): Promise<boolean | void> {
    if (!text) {
        toast.warning($L('AI 未生成内容'))
        return false
    }
    saving.value = true
    try {
        const {data} = await post<ReportAnalysis | null>('report/analysave', {id, text, model})
        analysis.value = data ?? {text, updated_at: dayjs().format('YYYY-MM-DD HH:mm:ss')}
        toast.success($L('AI 分析已更新'))
    } catch (error) {
        toastApiError(error)
        throw error
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <div class="flex min-h-full flex-col p-5">
        <div class="flex items-center gap-1.5 text-[20px] leading-snug font-medium text-text select-text">
            <span class="min-w-0 break-all">{{ shown.title }}</span>
            <DooSpin v-if="loading > 0" class="shrink-0 *:text-[14px]" />
        </div>
        <template v-if="shown.id">
            <div class="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-b border-separator pb-4 text-text-2">
                <div class="flex items-center gap-2">
                    <span class="text-text-3">{{ $L('汇报人') }}</span>
                    <UserAvatar class="cursor-pointer" :userid="shown.userid ?? 0" :size="28" @click="runCommand('user.open', shown.userid ?? 0)" />
                </div>
                <div class="flex items-center gap-2">
                    <span class="text-text-3">{{ $L('提交时间') }}</span>
                    <span>{{ shown.created_at }}</span>
                </div>
                <div class="flex min-w-0 items-center gap-2">
                    <span class="shrink-0 text-text-3">{{ $L('汇报对象') }}</span>
                    <span v-if="!shown.receives_user?.length">-</span>
                    <div v-else class="flex flex-wrap gap-1">
                        <UserAvatar
                            v-for="item in shown.receives_user"
                            :key="item.userid"
                            class="cursor-pointer"
                            :userid="item.userid"
                            :size="28"
                            @click="runCommand('user.open', item.userid)"
                        />
                    </div>
                </div>
                <div v-if="shown.report_link" class="flex items-center gap-2" :title="`${$L('分享时间')}：${shown.report_link.created_at}`">
                    <span class="text-text-3">{{ $L('分享人') }}</span>
                    <UserAvatar class="cursor-pointer" :userid="shown.report_link.userid" :size="28" @click="runCommand('user.open', shown.report_link.userid)" />
                </div>
            </div>
            <!-- eslint-disable-next-line vue/no-v-html -- 汇报正文是编辑器输出的 HTML -->
            <div v-if="detail" ref="contentEl" class="rich-content mt-4 text-text select-text" @click="onContentClick" v-html="detail.content" />
            <div v-if="detail && microApps.assistantVisible" class="mt-6 rounded-lg bg-fill p-4">
                <div class="flex items-center justify-between gap-3">
                    <span class="font-medium text-text">{{ $L('AI 分析') }}</span>
                    <DooButton type="primary" size="small" :loading="saving" @click="analyze">
                        {{ analysis ? $L('重新分析') : $L('生成分析') }}
                    </DooButton>
                </div>
                <template v-if="analysis">
                    <div v-if="analysis.updated_at" class="mt-2 text-[12px] text-text-3">{{ $L('最后更新：') }}{{ analysis.updated_at }}</div>
                    <MarkdownView class="mt-2 select-text" :text="analysis.text" />
                </template>
                <div v-else class="mt-2 text-text-3">{{ $L('暂无 AI 分析，点击右侧按钮生成。') }}</div>
            </div>
        </template>
    </div>
</template>
