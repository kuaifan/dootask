<script setup lang="ts">
/**
 * 标签输入：输入分隔符（默认逗号）、回车或失焦时把输入的文字变成一个标签；v-model 绑定字符串数组
 *
 * <DooTagInput v-model="columns" :cut="[',', '，', ' ']" :placeholder="$L('输入后回车')" />
 *
 * - 粘贴的文字按分隔符拆成多个；重复的不加（提示「该标签已存在」）；max 限制个数
 * - 输入框为空时退格删掉最后一个；点标签文字弹框改名；鼠标拖动调整顺序
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef} from 'vue'
import Sortable from 'sortablejs'
import {X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {dialog} from './dialog'
import DooIcon from './DooIcon.vue'
import {INPUT_SIZES, inputBoxClass, useFieldError} from './input'

const TIP_DURATION = 2000

const {cut = ',', placeholder = '', max = 0, disabled = false} = defineProps<{
    cut?: string | string[]
    placeholder?: string
    max?: number
    disabled?: boolean
}>()

const tags = defineModel<string[]>({default: () => []})

const list = useTemplateRef<HTMLElement>('list')
const input = useTemplateRef<HTMLInputElement>('input')
const error = useFieldError()
const text = ref('')
const focused = ref(false)
const tip = ref('')

const cuts = computed(() => (Array.isArray(cut) ? cut : [cut]).filter(Boolean))

let tipTimer: ReturnType<typeof setTimeout> | undefined

function showTip(message: string) {
    tip.value = message
    clearTimeout(tipTimer)
    tipTimer = setTimeout(() => tip.value = '', TIP_DURATION)
}

/** 加一个标签；到上限时返回 false */
function add(value: string): boolean {
    const name = value.trim()
    if (!name) {
        return true
    }
    if (max > 0 && tags.value.length >= max) {
        showTip($L('最多只能添加(*)个', max))
        return false
    }
    if (tags.value.includes(name)) {
        showTip($L('该标签已存在'))
        return true
    }
    tags.value = [...tags.value, name]
    return true
}

function split(value: string): string[] {
    return cuts.value.reduce<string[]>((parts, sep) => parts.flatMap(part => part.split(sep)), [value])
}

function onInput() {
    const parts = split(text.value)
    if (parts.length > 1) {
        text.value = parts.pop() ?? ''
        parts.every(add)
    }
}

function commit() {
    add(text.value)
    text.value = ''
}

function onKeydown(event: KeyboardEvent) {
    if (event.isComposing) {
        return
    }
    if (event.key === 'Enter') {
        event.preventDefault()
        commit()
    } else if (event.key === 'Backspace' && !text.value && tags.value.length > 0) {
        tags.value = tags.value.slice(0, -1)
    }
}

function onPaste(event: ClipboardEvent) {
    const content = event.clipboardData?.getData('text') ?? ''
    if (!content) {
        return
    }
    event.preventDefault()
    split(content).every(add)
}

function onBlur() {
    focused.value = false
    commit()
}

function remove(index: number) {
    tags.value = tags.value.filter((_, i) => i !== index)
    input.value?.focus()
}

function edit(index: number) {
    void dialog.input({
        title: $L('编辑'),
        placeholder: $L('请输入名称'),
        value: tags.value[index],
        autofocus: true,
        onOk: value => {
            const name = value.trim()
            if (!name) {
                return $L('请输入名称')
            }
            const exists = tags.value.indexOf(name)
            if (exists !== -1 && exists !== index) {
                return $L('该标签已存在')
            }
            tags.value = tags.value.map((item, i) => i === index ? name : item)
        },
    })
}

let sorter: Sortable | undefined
let dragNext: Node | null = null

onMounted(() => {
    sorter = Sortable.create(list.value!, {
        animation: 150,
        draggable: '[data-tag]',
        disabled,
        onStart: ({item}) => {
            dragNext = item.nextSibling
        },
        onEnd: ({item, from, oldIndex, newIndex}) => {
            from.insertBefore(item, dragNext)
            dragNext = null
            if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) {
                return
            }
            const next = [...tags.value]
            next.splice(newIndex, 0, ...next.splice(oldIndex, 1))
            tags.value = next
        },
    })
})

onBeforeUnmount(() => {
    sorter?.destroy()
    clearTimeout(tipTimer)
})

defineExpose({focus: () => input.value?.focus()})
</script>

<template>
    <div
        ref="list"
        class="flex h-auto! min-h-(--input-height) w-full cursor-text flex-wrap items-center gap-x-1.5 py-[3px]"
        :class="[INPUT_SIZES.default, inputBoxClass({disabled, focused, error})]"
        @click="input?.focus()"
    >
        <span
            v-for="(tag, index) in tags"
            :key="tag"
            data-tag
            class="my-0.5 flex h-[22px] max-w-full items-center rounded-[3px] bg-fill pl-1.5 leading-[22px] text-text-2"
        >
            <span class="cursor-pointer truncate" @click.stop="!disabled && edit(index)">{{ tag }}</span>
            <button
                v-if="!disabled"
                type="button"
                class="flex h-full w-5 shrink-0 cursor-pointer items-center justify-center text-text-3 hover:text-text"
                :aria-label="$L('删除')"
                @click.stop="remove(index)"
            ><DooIcon :icon="X" class="text-[12px]" /></button>
            <span v-else class="w-1.5" />
        </span>
        <input
            ref="input"
            v-model="text"
            class="my-0.5 h-[22px] min-w-20 flex-1 bg-transparent leading-[22px] outline-none placeholder:text-text-4"
            :placeholder="tip || (tags.length > 0 ? '' : placeholder)"
            :disabled="disabled"
            @input="onInput"
            @keydown="onKeydown"
            @paste="onPaste"
            @focus="focused = true"
            @blur="onBlur"
        >
    </div>
</template>
