<script setup lang="ts">
/**
 * 输入框（单行 / 多行）：灰底无边框，悬停浅主色描边，聚焦主色描边并转为表面色底；尺寸取 --control-*
 *
 * <DooInput v-model="name" :placeholder="$L('名称')" clearable/>
 * <DooInput v-model.trim="desc" type="textarea" :autosize="{minRows: 2, maxRows: 6}" :maxlength="255" show-count/>
 * <DooInput v-model="key" type="search" @enter="onSearch"><template #prefix><DooIcon :icon="Search"/></template></DooInput>
 * <DooInput v-model="days" type="number"><template #append>{{$L('天')}}</template></DooInput>
 *
 * 插槽：prefix / suffix 在框内左右（图标），prepend / append 贴在框外左右（文字或 DooButton）
 * 事件：change、focus、blur、keydown、enter（回车，输入法选词中不触发）、clear；其余原生事件与属性（placeholder、readonly、keyup、paste 等）透传到输入元素
 * 输入法选词过程中不更新 v-model，选定后再更新
 * 方法：focus({cursor: 'start' | 'end' | 'all', preventScroll})、blur()、select()、clear()；原生元素为 input
 * parser：输入时过滤内容，返回处理后的文字（框里同步显示处理结果）
 * 密码框自带显示 / 隐藏切换；多行 autosize 时随内容增高，宽度变化（如从隐藏变为显示）时重新计算
 */
import {computed, nextTick, onMounted, ref, useAttrs, useTemplateRef, watch} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {CircleX, Eye, EyeOff} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import type {ButtonSize} from './button'
import {INPUT_ADDON, INPUT_SIZES, inputBoxClass, useFieldError} from './input'

defineOptions({inheritAttrs: false})

const {type = 'text', size = 'default', rows = 2, ...props} = defineProps<{
    type?: string
    size?: ButtonSize
    disabled?: boolean
    /** 无底色、无描边、无内边距，像普通文字一样（任务标题、搜索栏），字号行高由使用处决定 */
    plain?: boolean
    clearable?: boolean
    maxlength?: number
    showCount?: boolean
    /** 多行：初始行数 */
    rows?: number
    /** 多行：随内容增高，true 或 {minRows, maxRows} */
    autosize?: boolean | {minRows?: number, maxRows?: number}
    /** 输入时过滤内容（如去掉文件名里的非法字符） */
    parser?: (text: string) => string
}>()

const model = defineModel<string | number>({default: ''})

const emit = defineEmits<{
    change: [value: string]
    focus: [event: FocusEvent]
    blur: [event: FocusEvent]
    keydown: [event: KeyboardEvent]
    enter: [event: KeyboardEvent]
    clear: []
}>()

defineSlots<{
    prefix?(): unknown
    suffix?(): unknown
    prepend?(): unknown
    append?(): unknown
}>()

const attrs = useAttrs()
const input = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('input')
const focused = ref(false)
const error = useFieldError()
const passwordVisible = ref(false)
let composing = false

const isTextarea = computed(() => type === 'textarea')
/** autosize 时初始行数取最少行数：textarea 的 scrollHeight 不会小于 rows 撑出的高度 */
const textareaRows = computed(() => props.autosize ? (props.autosize === true ? 1 : props.autosize.minRows ?? 1) : rows)
const nativeType = computed(() => type === 'password' && passwordVisible.value ? 'text' : type)
const length = computed(() => String(model.value ?? '').length)
const showClear = computed(() => props.clearable && !isTextarea.value && !props.disabled && !attrs.readonly && length.value > 0)
const showPasswordToggle = computed(() => type === 'password' && !props.disabled)
const showCounter = computed(() => props.showCount && !!props.maxlength)

// class、style 放在根元素，其余属性与事件透传到输入元素
const rootAttrs = computed(() => ({class: attrs.class, style: attrs.style}))
const inputAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== 'class' && key !== 'style')))

const boxClass = computed(() => {
    if (props.plain) {
        return 'h-auto p-0 text-(length:--input-font) text-text'
    }
    // 多行的左右留白放进 textarea 里，右下角的拖动手柄才贴着框的角
    return [inputBoxClass({disabled: props.disabled, focused: focused.value, error: error.value}), isTextarea.value && 'relative h-auto items-stretch px-0!']
})

// 多行：上下留白让单行时与同尺寸单行框同高；有字数时底部再留出字数的位置
const textareaClass = computed(() => {
    if (props.plain) {
        // 无边框的多行（任务标题、子任务名）一律不显示右下角拖动手柄
        return 'resize-none p-0'
    }
    return [
        '[--textarea-line:calc(var(--input-font)+8px)] px-(--input-padding) py-[calc((var(--input-height)-2px-var(--textarea-line))/2)] leading-(--textarea-line)',
        props.autosize ? 'resize-none' : 'resize-y',
        showCounter.value && 'pb-5',
    ]
})

// 值由组件直接写入原生元素，不走模板绑定，输入法选词中途重新渲染也不会打断
function syncValue() {
    const el = input.value
    const text = String(model.value ?? '')
    if (el && el.value !== text) {
        el.value = text
    }
}

function resize() {
    const el = input.value
    if (!isTextarea.value || !props.autosize || !el) {
        return
    }
    const {minRows = 1, maxRows} = props.autosize === true ? {} : props.autosize
    const style = getComputedStyle(el)
    const lineHeight = parseFloat(style.lineHeight)
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    el.style.height = 'auto'
    let height = Math.max(el.scrollHeight, minRows * lineHeight + padding)
    if (maxRows) {
        height = Math.min(height, maxRows * lineHeight + padding)
    }
    el.style.height = `${height}px`
    el.style.overflowY = el.scrollHeight > height ? 'auto' : 'hidden'
}

watch(model, () => {
    syncValue()
    void nextTick(resize)
})
watch(() => props.autosize, () => nextTick(resize))

onMounted(() => {
    syncValue()
    resize()
})

// 宽度变化会改变换行，重新计算高度；元素从隐藏变为显示时也会触发
let observedWidth = 0
useResizeObserver(input, ([entry]) => {
    if (entry && entry.contentRect.width !== observedWidth) {
        observedWidth = entry.contentRect.width
        resize()
    }
})

function onInput(event: Event) {
    if (composing) {
        return
    }
    const el = event.target as HTMLInputElement
    if (props.parser) {
        const text = props.parser(el.value)
        if (text !== el.value) {
            el.value = text
        }
    }
    model.value = el.value
}

function onKeydown(event: KeyboardEvent) {
    emit('keydown', event)
    if (event.key === 'Enter' && !event.isComposing && !composing) {
        emit('enter', event)
    }
}

function onCompositionEnd(event: CompositionEvent) {
    composing = false
    onInput(event)
}

function onFocus(event: FocusEvent) {
    focused.value = true
    emit('focus', event)
}

function onBlur(event: FocusEvent) {
    focused.value = false
    emit('blur', event)
}

// 点在框内空白、前后图标上也聚焦输入，且不让已聚焦的输入失焦
function onBoxMousedown(event: MouseEvent) {
    if (event.target !== input.value && !props.disabled) {
        event.preventDefault()
        focus()
    }
}

function focus({cursor, preventScroll}: {cursor?: 'start' | 'end' | 'all', preventScroll?: boolean} = {}) {
    const el = input.value
    if (!el) {
        return
    }
    el.focus({preventScroll})
    if (cursor === 'all') {
        el.select()
    } else if (cursor) {
        const position = cursor === 'start' ? 0 : el.value.length
        try {
            el.setSelectionRange(position, position)
        } catch {
            // number、email 等类型不支持设置光标位置
        }
    }
}

function clear() {
    model.value = ''
    emit('change', '')
    emit('clear')
    if (focused.value) {
        focus()
    }
}

defineExpose({
    input,
    focus,
    clear,
    blur: () => input.value?.blur(),
    select: () => input.value?.select(),
})
</script>

<template>
    <div v-bind="rootAttrs" class="flex w-full min-w-0 items-stretch align-middle" :class="INPUT_SIZES[size]">
        <span v-if="$slots.prepend" :class="[INPUT_ADDON, 'rounded-l-(--input-radius)']">
            <slot name="prepend" />
        </span>
        <div
            class="flex min-w-0 flex-1 cursor-text items-center gap-1.5"
            :class="[boxClass, $slots.prepend && 'rounded-l-none', $slots.append && 'rounded-r-none']"
            @mousedown="onBoxMousedown"
        >
            <span v-if="$slots.prefix" class="flex shrink-0 items-center gap-1.5 text-text-3 *:text-[16px] touch:*:text-[18px]"><slot name="prefix" /></span>
            <textarea
                v-if="isTextarea"
                ref="input"
                v-bind="inputAttrs"
                :rows="textareaRows"
                :maxlength="maxlength"
                :disabled="disabled"
                class="w-full min-w-0 flex-1 border-0 bg-transparent text-inherit outline-none placeholder:text-input-placeholder disabled:cursor-not-allowed"
                :class="textareaClass"
                @input="onInput"
                @change="emit('change', ($event.target as HTMLTextAreaElement).value)"
                @focus="onFocus"
                @blur="onBlur"
                @keydown="onKeydown"
                @compositionstart="composing = true"
                @compositionend="onCompositionEnd"
            />
            <input
                v-else
                ref="input"
                v-bind="inputAttrs"
                :type="nativeType"
                :maxlength="maxlength"
                :disabled="disabled"
                class="h-full w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit outline-none placeholder:text-input-placeholder disabled:cursor-not-allowed"
                @input="onInput"
                @change="emit('change', ($event.target as HTMLInputElement).value)"
                @focus="onFocus"
                @blur="onBlur"
                @keydown="onKeydown"
                @compositionstart="composing = true"
                @compositionend="onCompositionEnd"
            >
            <span
                v-if="showClear || showPasswordToggle || showCounter || $slots.suffix"
                class="flex shrink-0 items-center gap-1.5 text-text-3 *:text-[16px] touch:*:text-[18px]"
                :class="isTextarea && 'pointer-events-none absolute right-(--input-padding) bottom-1'"
            >
                <i v-if="showClear" class="flex cursor-pointer text-text-4 transition-colors duration-200 hover:text-text-2" @mousedown.prevent @click="clear">
                    <DooIcon :icon="CircleX" />
                </i>
                <i v-if="showPasswordToggle" class="flex cursor-pointer text-text-4 transition-colors duration-200 hover:text-text-2" @mousedown.prevent @click="passwordVisible = !passwordVisible">
                    <DooIcon :icon="passwordVisible ? EyeOff : Eye" />
                </i>
                <span v-if="showCounter" class="text-[12px]! text-text-4 tabular-nums">{{ length }}/{{ maxlength }}</span>
                <slot name="suffix" />
            </span>
        </div>
        <span v-if="$slots.append" :class="[INPUT_ADDON, 'rounded-r-(--input-radius)']">
            <slot name="append" />
        </span>
    </div>
</template>
