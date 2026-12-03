<script setup lang="ts">
/**
 * 表单项（放在 DooForm 里）：标签 + 控件 + 校验提示，提示悬在控件下方的留白里（不撑高表单）
 *
 * - label 或 #label 为标签，没有标签时空出标签列与上下对齐；prop 为 model 里的字段（支持 a.b、list.0.name），有 prop 才参与校验与重置
 * - required 显示必填星号并按必填校验；rules 与表单 rules[prop] 合并
 * - 自动校验：控件失焦时校验 trigger 含 blur 的规则，字段值变化时校验 trigger 含 change 的规则；
 *   只在焦点到过该项或已经提交校验过之后才做，接口回填数据不会冒出提示
 * - 里面放任何控件都行：失焦靠冒泡的 focusout、值变化靠监听 model；DooInput 等输入框出错时描边变红
 * - 表单项里嵌套的表单项（一行放多个控件）不占标签列、没有底部间距
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, useTemplateRef, watch} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {formItemKey, formKey, getByPath, matchTrigger, setByPath, validateRules, type FormItemHandle, type FormRule, type FormTrigger} from './form'

const props = defineProps<{
    label?: string
    prop?: string
    required?: boolean
    rules?: FormRule | FormRule[]
}>()

defineSlots<{
    default?(): unknown
    label?(): unknown
}>()

const form = inject(formKey, undefined)
const nested = !!inject(formItemKey, null)
const root = useTemplateRef<HTMLElement>('root')
const labelText = useTemplateRef<HTMLElement>('labelText')
const message = ref('')
const touched = ref(false)
let resetting = false
let validateSeq = 0
let initialValue: unknown

provide(formItemKey, {error: computed(() => !!message.value)})

const value = computed(() => props.prop && form?.model ? getByPath(form.model, props.prop) : undefined)
const fieldRules = computed(() => {
    const formRules = props.prop ? form?.rules.value[props.prop] : undefined
    const list = ([] as FormRule[]).concat(formRules ?? [], props.rules ?? [])
    if (props.required && !list.some(rule => rule.required)) {
        list.unshift({required: true})
    }
    return list
})
const isRequired = computed(() => fieldRules.value.some(rule => rule.required))
const position = computed(() => form?.position.value ?? 'right')
// 标签列宽度；没有标签的项也空出这一列，与上下的控件对齐（嵌套项除外）
const labelWidth = computed(() => nested ? undefined : form?.labelColumnWidth.value)

function clone<T>(data: T): T {
    return data && typeof data === 'object' ? JSON.parse(JSON.stringify(data)) as T : data
}

async function validate(trigger?: FormTrigger): Promise<boolean> {
    if (!trigger) {
        touched.value = true
    }
    const rules = props.prop ? fieldRules.value.filter(rule => matchTrigger(rule, trigger)) : []
    if (rules.length === 0) {
        if (!trigger) {
            message.value = ''
        }
        return true
    }
    // 自定义校验可能是异步的，只采用最后一次校验的结果
    const seq = ++validateSeq
    const text = await validateRules(rules, value.value)
    if (seq === validateSeq) {
        message.value = text
    }
    return !text
}

function clearValidate() {
    validateSeq++
    message.value = ''
    touched.value = false
}

function resetField() {
    resetting = true
    if (props.prop && form?.model) {
        setByPath(form.model, props.prop, clone(initialValue))
    }
    // 值变化的监听在下一轮执行，等它跑完再恢复
    void nextTick(() => {
        resetting = false
    })
    clearValidate()
}

watch(value, () => {
    if (!resetting && touched.value) {
        void validate('change')
    }
}, {deep: true})

// 焦点仍在本项里（如从输入框移到它的清空按钮）不算失焦
function onFocusout(event: FocusEvent) {
    if (!root.value?.contains(event.relatedTarget as Node | null)) {
        void validate('blur')
    }
}

const handle: FormItemHandle = {
    get prop() {
        return props.prop
    },
    validate,
    resetField,
    clearValidate,
}

let removeItem: (() => void) | undefined
onMounted(() => {
    initialValue = clone(value.value)
    removeItem = form?.addItem(handle)
})
onBeforeUnmount(() => removeItem?.())

// 标签文字宽度（含必填星号）报给表单，不传 labelWidth 时取最宽的作为标签列宽
useResizeObserver(labelText, ([entry]) => {
    if (form && !nested && entry && entry.contentRect.width > 0) {
        form.setLabelWidth(handle, (entry.target as HTMLElement).offsetWidth)
    }
})

defineExpose({validate, resetField, clearValidate})
</script>

<template>
    <div
        ref="root"
        :class="[
            position === 'top' ? 'block' : 'flex items-start',
            !nested && 'mb-6 touch:mb-7',
        ]"
    >
        <label
            v-if="label || $slots.label || labelWidth"
            class="shrink-0 text-[14px] text-text-2 touch:text-[15px]"
            :class="position === 'top'
                ? 'block pb-2 text-left leading-5 font-medium'
                : ['box-content py-1.5 pr-3 leading-5 whitespace-nowrap touch:py-2.5', position === 'left' ? 'text-left' : 'text-right']"
            :style="labelWidth ? {width: `${labelWidth}px`} : undefined"
        >
            <span ref="labelText" class="inline-block"><span v-if="isRequired" class="mr-1 text-danger">*</span><slot name="label">{{ label }}</slot></span>
        </label>
        <div class="relative min-w-0 text-[14px] leading-8 touch:text-[16px] touch:leading-10" :class="form?.inline.value ? 'flex-none' : 'flex-1'" @focusin="touched = true" @focusout="onFocusout">
            <slot />
            <Transition
                enter-active-class="transition-[opacity,translate] duration-200"
                leave-active-class="transition-[opacity,translate] duration-200"
                enter-from-class="-translate-y-1 opacity-0"
                leave-to-class="-translate-y-1 opacity-0"
            >
                <div v-if="message" class="absolute top-full left-0 pt-1 text-[12px] leading-4 text-danger-text touch:text-[13px] touch:leading-[18px]">{{ message }}</div>
            </Transition>
        </div>
    </div>
</template>
