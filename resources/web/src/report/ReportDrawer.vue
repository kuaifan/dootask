<script setup lang="ts">
/**
 * 工作报告抽屉：我的汇报 / 收到的汇报（带未读数），切到哪个标签才加载哪个列表
 * - 查看、编辑：Electron 开独立窗口，其他平台在抽屉里再开一层（详情 950、编辑 1000）
 * - draft 变化时打开新增层（report.draft 暂存了草稿，编辑页取出来填上）
 * - 保存成功（本层或独立窗口）后关掉编辑层，切回「我的汇报」并刷新
 * - 当前标签、详情层、编辑层交给 AI 助手页面上下文（reportViewing）
 */
import {nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch, watchEffect} from 'vue'
import {$L} from '@/i18n'
import {isElectron} from '@/platform/env'
import {useBadgeStore} from '@/shell/badges'
import ReportDetail from './ReportDetail.vue'
import ReportEdit from './ReportEdit.vue'
import ReportMy from './ReportMy.vue'
import ReportReceive from './ReportReceive.vue'
import {openReportDetailWindow, openReportEditWindow, reportSavedCount} from './windows'
import type {ReportItem, ReportTab} from './types'
import {refreshReportUnread} from './unread'
import {reportViewing} from './viewing'

const {tab: initialTab = 'my', draft} = defineProps<{
    tab?: ReportTab
    /** 打开带草稿的新增汇报（每次取不同的值） */
    draft?: number
}>()

const badges = useBadgeStore()
const myList = useTemplateRef<InstanceType<typeof ReportMy>>('myList')

const tab = ref<ReportTab>(initialTab)
watch(() => initialTab, value => (tab.value = value))

const detailOpen = ref(false)
const detailReport = ref<ReportItem>()
const editOpen = ref(false)
const editId = ref(0)

onMounted(() => refreshReportUnread(0))

function view(report: ReportItem) {
    if (isElectron) {
        openReportDetailWindow(report)
        return
    }
    detailReport.value = report
    detailOpen.value = true
}

function edit(id: number) {
    if (isElectron) {
        openReportEditWindow(id)
        return
    }
    editId.value = id
    editOpen.value = true
}

watch(() => draft, value => {
    if (value) {
        editOpen.value = false
        void nextTick(() => edit(0))
    }
}, {immediate: true})

function saved() {
    editOpen.value = false
    tab.value = 'my'
    void myList.value?.load()
}

watch(reportSavedCount, saved)

watchEffect(() => {
    reportViewing.tab = tab.value
    reportViewing.detail = detailOpen.value && detailReport.value ? {id: detailReport.value.id, title: detailReport.value.title} : null
    reportViewing.editId = editOpen.value ? editId.value : null
})

onBeforeUnmount(() => Object.assign(reportViewing, {detail: null, editId: null}))
</script>

<template>
    <div class="absolute inset-0 flex flex-col p-5">
        <DooTabs v-model="tab" class="min-h-0 flex-1">
            <DooTabPane name="my" class="h-full" :label="$L('我的汇报')">
                <ReportMy v-if="tab === 'my'" ref="myList" @view="view" @edit="edit" />
            </DooTabPane>
            <DooTabPane name="receive" class="h-full" :label="$L('收到的汇报')" :count="badges.report" count-type="danger">
                <ReportReceive v-if="tab === 'receive'" @view="view" @read="refreshReportUnread()" />
            </DooTabPane>
        </DooTabs>
        <DooDrawer v-model:open="detailOpen" :size="950">
            <ReportDetail v-if="detailReport" :target="detailReport.id" :initial="detailReport" />
        </DooDrawer>
        <DooDrawer v-model:open="editOpen" :size="1000">
            <ReportEdit v-if="editOpen" :report-id="editId" class="absolute! inset-0" @saved="saved" />
        </DooDrawer>
    </div>
</template>
