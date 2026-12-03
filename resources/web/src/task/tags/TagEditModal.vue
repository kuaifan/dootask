<script setup lang="ts">
/**
 * 新建 / 编辑项目标签：名称（必填）、描述、颜色（必填），project/tag/save
 * - 新建时可「使用示例标签」：点一个填进表单；打开「多选」后可勾选多个一次保存（表单变只读）
 * - 保存成功 emit saved（新建 / 更新后的标签列表）
 *
 * modal.value.open({name})            // 新建，可预填名称
 * modal.value.open(tag)                // 编辑
 */
import {computed, nextTick, reactive, ref, useTemplateRef} from 'vue'
import {Square, SquareCheck} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L, languageName} from '@/i18n'
import {tagStyle} from '@/task/tag-colors'
import TaskTags from '@/task/TaskTags.vue'
import type DooForm from '@/ui/DooForm.vue'
import type DooInput from '@/ui/DooInput.vue'
import type {FormRules} from '@/ui/form'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {tagExamples, type TagExample} from './examples'
import {saveProjectTag, type ProjectTag, type TagDraft} from './tags'

const {projectId} = defineProps<{
    projectId: number
}>()

const emit = defineEmits<{
    saved: [tags: ProjectTag[]]
}>()

const touch = useTouch()
const form = useTemplateRef<InstanceType<typeof DooForm>>('form')
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')

const visible = ref(false)
const loading = ref(false)
const data = reactive<TagDraft>({project_id: 0, name: '', desc: '', color: ''})
const examplesShow = ref(false)
const multiple = ref(false)
const picked = ref<TagExample[]>([])

const examples = tagExamples(languageName)

const rules: FormRules = {
    name: [{required: true, message: $L('请输入标签名称'), trigger: 'blur'}],
    color: [{required: true, message: $L('请选择标签颜色'), trigger: 'blur'}],
}

const saveText = computed(() => multiple.value && picked.value.length > 0 ? `${$L('保存')} (${picked.value.length})` : $L('保存'))

function open(tag: Partial<ProjectTag> = {}) {
    Object.assign(data, {id: tag.id, project_id: projectId, name: tag.name ?? '', desc: tag.desc ?? '', color: tag.color ?? ''})
    examplesShow.value = false
    multiple.value = false
    picked.value = []
    form.value?.clearValidate()
    visible.value = true
    if (!touch.value) {
        void nextTick(() => nameInput.value?.focus())
    }
}

function useExample(item: TagExample) {
    Object.assign(data, {name: item.name, desc: item.desc, color: item.color})
    if (multiple.value) {
        picked.value = picked.value.includes(item) ? picked.value.filter(one => one !== item) : [...picked.value, item]
    }
}

async function save() {
    if (loading.value) {
        return
    }
    if (multiple.value && picked.value.length === 0) {
        toast.warning($L('请选择示例标签'))
        return
    }
    if (!multiple.value && !await form.value?.validate()) {
        return
    }
    const drafts: TagDraft[] = multiple.value
        ? picked.value.map(item => ({project_id: projectId, name: item.name, desc: item.desc, color: item.color}))
        : [{...data}]
    loading.value = true
    try {
        const results = await Promise.all(drafts.map(saveProjectTag))
        toast.success(results.length === 1 ? results[0]!.msg : $L('全部保存成功'))
        visible.value = false
        emit('saved', results.map(result => result.data))
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

defineExpose({open})
</script>

<template>
    <DooModal v-model:open="visible" :title="data.id ? $L('编辑标签') : $L('新建标签')">
        <DooForm ref="form" :model="data" :rules="rules" @submit="save">
            <DooFormItem prop="name" :label="$L('标签名称')">
                <DooInput ref="nameInput" v-model="data.name" :disabled="multiple" :placeholder="$L('请输入标签名称')" />
            </DooFormItem>
            <DooFormItem prop="desc" :label="$L('标签描述')">
                <DooInput v-model="data.desc" :disabled="multiple" :placeholder="$L('请输入标签描述')" />
            </DooFormItem>
            <DooFormItem prop="color" :label="$L('标签颜色')">
                <DooColorPicker v-model="data.color" :disabled="multiple" />
            </DooFormItem>
            <DooFormItem v-if="!data.id">
                <div v-if="!examplesShow" class="-my-3 cursor-pointer text-primary" @click="examplesShow = true">{{ $L('使用示例标签') }}</div>
                <ul v-else class="flex flex-wrap gap-2">
                    <li
                        class="flex h-[34px] cursor-pointer items-center gap-1 rounded-[18px] px-3 transition-colors"
                        :class="multiple ? 'bg-primary text-on-accent' : 'bg-fill hover:bg-fill-pressed'"
                        @click="multiple = !multiple"
                    >
                        <DooIcon :icon="multiple ? SquareCheck : Square" class="text-[16px]" />
                        {{ $L('多选') }}
                    </li>
                    <li v-for="item in examples" :key="item.name" class="relative h-[34px] cursor-pointer" @click="useExample(item)">
                        <TaskTags :tags="[item]" class="h-full [&>li]:h-full [&>li]:rounded-[18px] [&>li]:px-[18px]" :class="{'[&>li]:pl-[34px]': multiple && picked.includes(item)}" />
                        <DooIcon v-if="multiple && picked.includes(item)" :icon="SquareCheck" class="absolute top-1/2 left-3 -translate-y-1/2 text-[16px]" :style="{color: tagStyle(item.color, 0).color}" />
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
