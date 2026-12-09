<script setup lang="ts">
/**
 * 新建 / 编辑任务模板：模板名称（必填）、任务标题、任务内容，project/task/template_save
 * - 新建时可「使用示例模板」：点一个填进表单；打开「多选」后可勾选多个一次保存（表单变只读）
 * - 保存成功 emit saved
 *
 * modal.value.open()          // 新建
 * modal.value.open(template)  // 编辑
 */
import {computed, nextTick, reactive, ref, useTemplateRef} from 'vue'
import {Square, SquareCheck} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L, languageName} from '@/i18n'
import type DooForm from '@/ui/DooForm.vue'
import type DooInput from '@/ui/DooInput.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type {TaskTemplate} from '../templates'
import FieldValueInput from '../fields/FieldValueInput.vue'
import {isFieldValueEmpty} from '../fields/format'
import {useProjectFieldStore} from '../fields/store'
import {templateExamples, type TemplateExample} from './examples'
import {saveTemplate, type TemplateDraft} from './manage'

const {projectId} = defineProps<{
    projectId: number
}>()

const emit = defineEmits<{
    saved: []
}>()

const touch = useTouch()
const fieldStore = useProjectFieldStore()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')

const visible = ref(false)
const loading = ref(false)
const data = reactive<TemplateDraft>({project_id: 0, name: '', title: '', content: ''})
const customValues = reactive<Record<number, unknown>>({})
const examplesShow = ref(false)
const multiple = ref(false)
const picked = ref<TemplateExample[]>([])

const projectFields = computed(() => fieldStore.fieldsOf(projectId).filter(item => item.enabled))

const examples = templateExamples(languageName)

const rules: FormRules = {
    name: [{required: true, message: $L('请输入模板名称'), trigger: 'blur'}],
}

const saveText = computed(() => multiple.value && picked.value.length > 0 ? `${$L('保存')} (${picked.value.length})` : $L('保存'))

function open(template?: TaskTemplate) {
    Object.assign(data, {id: template?.id, project_id: projectId, name: template?.name ?? '', title: template?.title ?? '', content: template?.content ?? ''})
    for (const key of Object.keys(customValues)) {
        delete customValues[Number(key)]
    }
    const rawCustom = template?.custom_fields
    if (rawCustom && typeof rawCustom === 'object') {
        for (const [k, v] of Object.entries(rawCustom)) {
            const id = Number(k)
            if (id > 0) {
                customValues[id] = Array.isArray(v) ? [...v] : v
            }
        }
    }
    if (projectId > 0) {
        void fieldStore.load(projectId)
    }
    examplesShow.value = false
    multiple.value = false
    picked.value = []
    form.value?.clearValidate()
    visible.value = true
    if (!touch.value) {
        void nextTick(() => nameInput.value?.focus())
    }
}

function collectCustomFields(): Record<string, unknown> | null {
    const out: Record<string, unknown> = {}
    for (const field of projectFields.value) {
        const val = customValues[field.id]
        if (!isFieldValueEmpty(field, val)) {
            out[String(field.id)] = val
        }
    }
    return Object.keys(out).length > 0 ? out : null
}

function useExample(item: TemplateExample) {
    Object.assign(data, {name: item.name, title: item.title, content: item.content})
    if (multiple.value) {
        picked.value = picked.value.includes(item) ? picked.value.filter(one => one !== item) : [...picked.value, item]
    }
}

async function save() {
    if (loading.value) {
        return
    }
    if (multiple.value && picked.value.length === 0) {
        toast.warning($L('请选择示例模板'))
        return
    }
    if (!multiple.value && !await form.value?.validate()) {
        return
    }
    const drafts: TemplateDraft[] = multiple.value
        ? picked.value.map(item => ({project_id: projectId, name: item.name, title: item.title, content: item.content}))
        : [{...data, custom_fields: collectCustomFields()}]
    loading.value = true
    try {
        const results = await Promise.all(drafts.map(saveTemplate))
        toast.success(results.length === 1 ? results[0]!.msg : $L('全部保存成功'))
        visible.value = false
        emit('saved')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

defineExpose({open})
</script>

<template>
    <DooModal v-model:open="visible" :title="data.id ? $L('编辑模板') : $L('新建模板')">
        <DooForm ref="form" :model="data" :rules="rules" @submit="save">
            <DooFormItem prop="name" :label="$L('模板名称')">
                <DooInput ref="nameInput" v-model="data.name" :disabled="multiple" :placeholder="$L('请输入模板名称')" />
            </DooFormItem>
            <DooFormItem prop="title" :label="$L('任务标题')">
                <DooInput v-model="data.title" :disabled="multiple" :placeholder="$L('请输入任务标题')" />
            </DooFormItem>
            <DooFormItem prop="content" :label="$L('任务内容')">
                <DooInput v-model="data.content" type="textarea" :autosize="{minRows: 4, maxRows: 12}" :disabled="multiple" :placeholder="$L('请输入任务内容')" />
            </DooFormItem>
            <template v-if="projectFields.length > 0 && !multiple">
                <div class="mb-3 border-t border-divider/60 pt-3 text-[12px] font-medium text-text-3">{{ $L('自定义字段预设') }}</div>
                <DooFormItem
                    v-for="field in projectFields"
                    :key="field.id"
                    :label="field.name"
                    class="mb-3!"
                >
                    <FieldValueInput
                        v-model="customValues[field.id]"
                        :field
                        :project-id="projectId"
                        size="small"
                    />
                </DooFormItem>
            </template>
            <DooFormItem v-if="!data.id">
                <div v-if="!examplesShow" class="-my-3 cursor-pointer text-primary" @click="examplesShow = true">{{ $L('使用示例模板') }}</div>
                <ul v-else class="flex flex-wrap gap-2">
                    <li
                        class="flex h-[34px] cursor-pointer items-center gap-1 rounded-[18px] px-3 transition-colors"
                        :class="multiple ? 'bg-primary text-on-accent' : 'bg-fill hover:bg-fill-pressed'"
                        @click="multiple = !multiple"
                    >
                        <DooIcon :icon="multiple ? SquareCheck : Square" class="text-[16px]" />
                        {{ $L('多选') }}
                    </li>
                    <li
                        v-for="item in examples"
                        :key="item.name"
                        class="h-[34px] cursor-pointer rounded-[18px] px-3 leading-[34px] transition-colors"
                        :class="multiple && picked.includes(item) ? 'bg-primary text-on-accent' : 'bg-fill hover:bg-fill-pressed'"
                        @click="useExample(item)"
                    >
                        {{ item.name }}
                    </li>
                </ul>
            </DooFormItem>
        </DooForm>
        <template #footer>
            <DooButton @click="visible = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="save">{{ saveText }}</DooButton>
        </template>
    </DooModal>
</template>
