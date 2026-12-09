<script setup lang="ts">
/**
 * 系统设置（设置子页 system，仅管理员）：六个标签，当前标签记在地址的 ?tab=（兼容旧版的 tab 值）
 * - 提交只存当前标签的字段，再存该标签的附属设置（项目模板 / 任务优先级 / 打包权限与 WebDAV）；成功后刷新全局系统设置与个人信息
 * - 标签栏吸顶：往上盖住表单区的上边距（横屏 pt-6、竖屏 p-4），滚动的内容不会从上方露出；
 *   标签栏自带的下边距挪给内容，吸顶时只盖到分隔线为止
 * - 重置把当前标签恢复到上次取到的数据；切换标签时其他标签未提交的修改保留
 */
import {computed, onMounted, ref, useTemplateRef} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {alertApiError, toastApiError} from '@/api/feedback'
import {refreshUserInfo} from '@/app/session'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {useSystemStore} from '@/system/settings'
import {toast} from '@/ui/toast'
import SettingForm from '../SettingForm.vue'
import AccountTab from './AccountTab.vue'
import ColumnTemplateEditor from './ColumnTemplateEditor.vue'
import FilePermissionSetting from './FilePermissionSetting.vue'
import FileTab from './FileTab.vue'
import GeneralTab from './GeneralTab.vue'
import GlobalFieldManager from './GlobalFieldManager.vue'
import MessageTab from './MessageTab.vue'
import PriorityEditor from './PriorityEditor.vue'
import ProjectTab from './ProjectTab.vue'
import SectionTitle from './SectionTitle.vue'
import {fetchSystemSetting, normalizeTab, SCOPE_FIELDS, type SystemForm, saveSystemScope, type SystemTab, toForm} from './system-setting'
import TaskTab from './TaskTab.vue'

/** 附属设置（项目模板、任务优先级、打包权限与 WebDAV）对外的方法 */
interface ExtraSetting {
    save(): Promise<void>
    reset(): void
}

const route = useRoute()
const router = useRouter()
const system = useSystemStore()
const extra = useTemplateRef<ExtraSetting>('extra')
const form = ref<SystemForm | null>(null)
const loading = ref(false)
let backup: SystemForm | null = null

const tab = computed<SystemTab>({
    get: () => normalizeTab(route.query['tab']),
    set: value => void router.replace({query: {...route.query, tab: value}}),
})

function apply(data: Record<string, unknown>) {
    backup = toForm(data)
    form.value = structuredClone(backup)
}

async function submit() {
    if (!form.value || loading.value) {
        return
    }
    loading.value = true
    try {
        const current = tab.value
        const saved = toForm(await saveSystemScope(form.value, current))
        backup = saved
        for (const field of SCOPE_FIELDS[current]) {
            Object.assign(form.value, {[field]: structuredClone(saved[field])})
        }
        await extra.value?.save()
        toast.success($L('修改成功'))
        system.load(true).catch(toastApiError)
        refreshUserInfo().catch(toastApiError)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function reset() {
    if (!form.value || !backup) {
        return
    }
    for (const field of SCOPE_FIELDS[tab.value]) {
        Object.assign(form.value, {[field]: structuredClone(backup[field])})
    }
    extra.value?.reset()
}

onMounted(() => {
    fetchSystemSetting().then(apply).catch(alertApiError)
})
</script>

<template>
    <SettingForm :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <DooTabs
            v-model="tab"
            class="sticky z-10 [&>[role=tablist]]:mb-0"
            :class="windowState.portrait ? '-top-4 -mt-4 bg-mobile-page pt-4' : '-top-6 -mt-6 bg-canvas pt-6'"
        >
            <DooTabPane name="general" :label="$L('基础设置')" />
            <DooTabPane name="account" :label="$L('帐号与安全')" />
            <DooTabPane name="project" :label="$L('项目设置')" />
            <DooTabPane name="task" :label="$L('任务设置')" />
            <DooTabPane name="message" :label="$L('消息设置')" />
            <DooTabPane name="file" :label="$L('文件与存储')" />
        </DooTabs>
        <div v-if="!form" class="flex justify-center pt-20 pb-16"><DooSpin /></div>
        <div v-else class="pt-6 pb-6">
            <GeneralTab v-if="tab === 'general'" v-model="form" />
            <AccountTab v-else-if="tab === 'account'" v-model="form" />
            <template v-else-if="tab === 'project'">
                <ProjectTab v-model="form" />
                <SectionTitle>{{ $L('项目模板') }}</SectionTitle>
                <ColumnTemplateEditor ref="extra" />
            </template>
            <template v-else-if="tab === 'task'">
                <TaskTab v-model="form" />
                <SectionTitle>{{ $L('任务优先级') }}</SectionTitle>
                <PriorityEditor ref="extra" />
                <SectionTitle>{{ $L('任务自定义字段') }}</SectionTitle>
                <GlobalFieldManager />
            </template>
            <MessageTab v-else-if="tab === 'message'" v-model="form" />
            <template v-else>
                <FileTab v-model="form" />
                <FilePermissionSetting ref="extra" />
            </template>
        </div>
    </SettingForm>
</template>
