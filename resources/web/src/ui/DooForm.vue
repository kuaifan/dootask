<script setup lang="ts">
/**
 * 表单：排版（标签在左 / 在上、标签宽度）+ 校验，表单项用 DooFormItem；规则写法见 ui/form.ts
 *
 * <DooForm ref="form" :model="formData" :rules="rules" @submit="save">
 *     <DooFormItem :label="$L('名称')" prop="name"><DooInput v-model="formData.name"/></DooFormItem>
 * </DooForm>
 * const valid = await form.value.validate()
 *
 * - labelPosition：right（标签右对齐）/ left / top（标签在上）；不传时宽屏 right、窄屏 top
 * - labelWidth：不传时取所有标签里最宽的，或传像素数；inline：表单项横排
 * - rules：{字段: 规则或规则数组}，表单项自己的 rules 会合并进来
 * - 方法：validate() / validateField(prop) 返回 Promise<boolean>；resetFields() 把字段恢复成表单项挂载时的值并清除提示；clearValidate(props?) 只清除提示
 * - 提交表单（回车）只发 submit 事件，不会刷新页面
 */
import {computed, provide, shallowReactive} from 'vue'
import {formItemKey, formKey, type FormItemHandle, type FormRules, type LabelPosition} from './form'
import {useNarrow} from './viewport'

const props = defineProps<{
    model?: Record<string, unknown>
    rules?: FormRules
    labelPosition?: LabelPosition
    labelWidth?: number
    inline?: boolean
}>()

const emit = defineEmits<{
    submit: [event: SubmitEvent]
}>()

defineSlots<{
    default?(): unknown
}>()

const narrow = useNarrow()
const items = shallowReactive(new Set<FormItemHandle>())
const labelWidths = shallowReactive(new Map<FormItemHandle, number>())

const position = computed<LabelPosition>(() => props.labelPosition ?? (narrow.value ? 'top' : 'right'))

provide(formKey, {
    get model() {
        return props.model
    },
    rules: computed(() => props.rules ?? {}),
    position,
    inline: computed(() => props.inline),
    labelColumnWidth: computed(() => {
        if (position.value === 'top') {
            return undefined
        }
        return props.labelWidth ?? Math.ceil(Math.max(0, ...labelWidths.values()))
    }),
    addItem(item) {
        items.add(item)
        return () => {
            items.delete(item)
            labelWidths.delete(item)
        }
    },
    setLabelWidth(item, width) {
        labelWidths.set(item, width)
    },
})
// 放在表单项里的子表单：它的表单项不算嵌套项，照常占标签列
provide(formItemKey, null)

async function validate(): Promise<boolean> {
    const results = await Promise.all([...items].filter(item => item.prop).map(item => item.validate()))
    return results.every(Boolean)
}

async function validateField(prop: string): Promise<boolean> {
    const item = [...items].find(entry => entry.prop === prop)
    return item ? item.validate() : true
}

function resetFields() {
    items.forEach(item => item.resetField())
}

function clearValidate(props?: string | string[]) {
    const list = props === undefined ? undefined : ([] as string[]).concat(props)
    items.forEach(item => {
        if (!list || (item.prop && list.includes(item.prop))) {
            item.clearValidate()
        }
    })
}

defineExpose({validate, validateField, resetFields, clearValidate})
</script>

<template>
    <form :class="inline && 'flex flex-wrap items-start gap-x-2.5'" @submit.prevent="emit('submit', $event as SubmitEvent)">
        <slot />
    </form>
</template>
