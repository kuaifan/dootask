<script setup lang="ts">
/**
 * 项目设置抽屉（720 宽）：名称、介绍（Markdown）、自动归档、AI 员工（AI 可用时）、共享模板、负责人视角（系统开启时）
 * - 底部固定取消 / 保存；全屏（窄屏）时两个按钮平分一行
 */
import {$L} from '@/i18n'
import {computed, ref, watch} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {alertApiError} from '@/api/feedback'
import {useMicroAppStore} from '@/microapp/store'
import {useSystemStore} from '@/system/settings'
import {toast} from '@/ui/toast'
import type {Project} from '../store'
import {saveSetting, settingOf, type ProjectSetting} from './manage'
import {employeeChanged, formOf, loadProjectEmployee, saveProjectEmployee, type ProjectEmployeeDetail, type ProjectEmployeeForm} from './ai-employee'
import ProjectEmployeeSection from './ProjectEmployeeSection.vue'

const {project} = defineProps<{
    project: Project
}>()

const open = defineModel<boolean>('open', {default: false})

const system = useSystemStore()
const microApps = useMicroAppStore()
const fullscreen = useMediaQuery('(width < 768px)')
const form = ref<ProjectSetting>(settingOf(project))
const loading = ref(false)
const ownerView = computed(() => system.settings['department_owner_project_view'] === 'open')
const employee = ref<ProjectEmployeeDetail | null>(null)
const employeeForm = ref<ProjectEmployeeForm | null>(null)

watch(open, show => {
    if (show) {
        form.value = settingOf(project)
        loadEmployee()
    }
})

/** AI 员工一块单独取，取不到（AI 未安装等）就不显示 */
function loadEmployee() {
    employee.value = null
    employeeForm.value = null
    if (!microApps.aiVisible) {
        return
    }
    loadProjectEmployee(project.id).then(detail => {
        employee.value = detail
        employeeForm.value = formOf(detail)
    }).catch(() => {})
}

async function submit() {
    loading.value = true
    try {
        const msg = await saveSetting(project.id, form.value)
        if (employee.value && employeeForm.value && employeeChanged(employee.value, employeeForm.value)) {
            await saveProjectEmployee(project.id, employeeForm.value)
        }
        toast.success(msg)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="720">
        <template #title>{{ $L('项目设置') }}</template>
        <div class="flex h-full flex-col">
            <DooForm class="min-h-0 flex-1 overflow-auto px-[25px] py-5" @submit="submit">
                <DooFormItem :label="$L('项目名称')">
                    <DooInput v-model="form.name" :maxlength="32" :placeholder="$L('必填')" />
                </DooFormItem>
                <DooFormItem :label="$L('项目介绍')">
                    <DooInput v-model="form.desc" type="textarea" :autosize="{minRows: 3, maxRows: 5}" :maxlength="255" :placeholder="`${$L('选填')} (${$L('支持 Markdown 格式')})`" />
                </DooFormItem>
                <DooFormItem :label="$L('自动归档')">
                    <DooRadioGroup v-model="form.archive_method">
                        <DooRadio value="system">{{ $L('系统默认') }}</DooRadio>
                        <DooRadio value="custom">{{ $L('自定义') }}</DooRadio>
                    </DooRadioGroup>
                    <div v-if="form.archive_method === 'system'" class="py-[5px] leading-5.5 break-all text-text-3">{{ $L('根据系统设置的自动归档规则执行') }}</div>
                    <template v-else>
                        <div class="py-[5px] leading-5.5 break-all text-text-3">{{ $L('任务完成(*)天后自动归档。', form.archive_days || 'n') }}</div>
                        <DooInput v-model="form.archive_days" class="mt-3 -mb-2.5 w-[110px]!" type="number">
                            <template #append>{{ $L('[day_unit].天') }}</template>
                        </DooInput>
                    </template>
                </DooFormItem>
                <ProjectEmployeeSection v-if="employee && employeeForm" v-model="employeeForm" :detail="employee" />
                <DooFormItem :label="$L('共享模板')">
                    <DooRadioGroup v-model="form.task_template_share">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <div class="py-[5px] leading-5.5 break-all text-text-3">
                        {{ form.task_template_share === 'open' ? $L('开启后，添加任务时可使用其他项目共享的任务模板。') : $L('关闭后，添加任务时仅加载本项目模板，不显示其他项目共享模板。') }}
                    </div>
                </DooFormItem>
                <DooFormItem v-if="ownerView" :label="$L('负责人视角')">
                    <DooRadioGroup v-model="form.department_owner_view">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <div class="py-[5px] leading-5.5 break-all text-text-3">
                        {{ form.department_owner_view === 'open' ? $L('开启后，部门负责人可只读查看本项目及其全员可见任务。') : $L('关闭后，本项目及其群聊对部门负责人视角隐藏。') }}
                    </div>
                </DooFormItem>
            </DooForm>
            <div class="flex shrink-0 justify-end gap-4 border-t border-separator px-[25px] py-4" :class="fullscreen ? '*:min-w-0 *:flex-1' : '*:min-w-[100px]'">
                <DooButton size="large" @click="open = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" size="large" :loading="loading" @click="submit">{{ $L('保存') }}</DooButton>
            </div>
        </div>
    </DooDrawer>
</template>
