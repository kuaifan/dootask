<script setup lang="ts">
/**
 * 新建项目（命令 project.add；App 竖屏时改开原生弹窗，见 shared-webview/project-add）：名称（至少 2 个字）、项目模板或自定义任务列表、是否开启工作流
 * - 选了模板后换成标签输入，可增删改任务列表；删光了回到选模板
 * - project/add 成功后存项目并打开；触屏不自动聚焦名称，避免一打开就弹出键盘
 * - 名称框右侧 AI 按钮（AI 可用时）：生成名称和任务列表，应用后填入（有列表时切到标签输入）
 */
import {computed, nextTick, onScopeDispose, reactive, ref, useTemplateRef} from 'vue'
import {Sparkles} from 'lucide-vue-next'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {openNativeProjectAdd} from '@/shared-webview/project-add'
import {registerCommand, runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import DooIcon from '@/ui/DooIcon.vue'
import type DooForm from '@/ui/DooForm.vue'
import type DooInput from '@/ui/DooInput.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {parseProjectOutput, projectBackground, projectMessages, renderProjectOutput} from './ai'
import {useProjectStore, type Project} from './store'
import {useProjectTemplateStore} from './templates'

const NAME_MIN = 2

const templates = useProjectTemplateStore()
const microApps = useMicroAppStore()
const touch = useTouch()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')

const open = ref(false)
const loading = ref(false)
const data = reactive({name: '', columns: [] as string[], flow: 'open'})

const rules: FormRules = {
    name: [
        {required: true, message: $L('请填写项目名称！'), trigger: 'change'},
        {type: 'string', min: NAME_MIN, message: $L('项目名称至少(*)个字！', NAME_MIN), trigger: 'change'},
    ],
}

const templateOptions = computed(() => [{name: $L('空白模板'), columns: []}, ...templates.columnTemplates])

onScopeDispose(registerCommand('project.add', () => {
    if (openNativeProjectAdd()) {
        return
    }
    Object.assign(data, {name: '', columns: [], flow: 'open'})
    form.value?.clearValidate()
    open.value = true
    templates.loadColumnTemplates().catch(error => console.warn('[project]', error))
    if (!touch.value) {
        void nextTick(() => nameInput.value?.focus())
    }
}))

function selectTemplate(index: unknown) {
    data.columns = [...templateOptions.value[Number(index)]?.columns ?? []]
}

function openAi() {
    runCommand('ai.assistant', {
        sessionKey: 'project-create',
        title: $L('AI 项目助手'),
        placeholder: $L('请简要描述项目目标、范围或关键里程碑，AI 将生成名称和任务列表'),
        examples: [$L('官网改版，下月底上线，按设计、开发、测试、发布推进'), $L('搭建客户反馈处理流程，从收集到修复跟进')],
        onBeforeSend: context => projectMessages(projectBackground(data, templates.columnTemplates), context),
        onRender: ({rawOutput}) => renderProjectOutput(rawOutput),
        onApply: ({rawOutput}) => {
            const parsed = parseProjectOutput(rawOutput)
            if (!parsed) {
                void dialog.error($L('AI 内容解析失败，请重试'))
                return false
            }
            if (parsed.name) {
                data.name = parsed.name
            }
            if (parsed.columns.length > 0) {
                data.columns = parsed.columns
            }
        },
        onAfterApply: () => {
            if (!touch.value) {
                nameInput.value?.focus()
            }
        },
    })
}

async function submit() {
    if (loading.value || !await form.value?.validate()) {
        return
    }
    loading.value = true
    try {
        const {data: project, msg} = await post<Project>('project/add', {
            name: data.name,
            columns: data.columns.join(','),
            flow: data.flow,
        })
        toast.success(msg)
        open.value = false
        useProjectStore().save(project)
        goForward({name: 'manage-project', params: {projectId: project.id}})
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('新建项目')">
        <DooForm ref="form" :model="data" :rules="rules" @submit="submit">
            <DooFormItem prop="name" :label="$L('项目名称')">
                <DooInput ref="nameInput" v-model="data.name">
                    <template v-if="microApps.assistantVisible" #suffix>
                        <button
                            type="button"
                            class="flex cursor-pointer items-center text-[16px] text-text-3 transition-colors hover:text-primary"
                            :aria-label="$L('AI 生成')"
                            :title="$L('AI 生成')"
                            @click="openAi"
                        >
                            <DooIcon :icon="Sparkles" />
                        </button>
                    </template>
                </DooInput>
            </DooFormItem>
            <DooFormItem v-if="data.columns.length > 0" :label="$L('任务列表')">
                <DooTagInput v-model="data.columns" :cut="[',', '，', ' ']" />
            </DooFormItem>
            <DooFormItem v-else :label="$L('项目模板')">
                <DooSelect :model-value="0" :placeholder="$L('请选择模板')" @update:model-value="selectTemplate">
                    <DooOption v-for="(item, index) in templateOptions" :key="index" :value="index">{{ item.name }}</DooOption>
                </DooSelect>
            </DooFormItem>
            <DooFormItem prop="flow" :label="$L('开启工作流')">
                <DooRadioGroup v-model="data.flow">
                    <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                    <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                </DooRadioGroup>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('添加') }}</DooButton>
        </template>
    </DooModal>
</template>
