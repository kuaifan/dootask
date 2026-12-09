<script setup lang="ts">
/**
 * 下拉选择：v-model 绑定选中值（多选为数组），里面放 DooOption（可用 DooOptionGroup 分组）；宽屏在下方弹出列表，窄屏从底部弹出面板
 *
 * <DooSelect v-model="type" :placeholder="$L('全部类型')"><DooOption value="task">{{$L('任务')}}</DooOption>...</DooSelect>
 * <DooSelect v-model="ids" multiple :max="10" clearable>
 * <DooSelect v-model="id" filterable :remote-method="search" :loading="searching">（远程搜索：输入停顿后调 remote-method(关键词)，选项由使用方换）
 *
 * - filterable 不传 remote-method 时按选项文字在本地过滤；多选达到 max 后再选会提示
 * - 清空时单选为 ''、多选为 []；有 value 为 '' 的选项（如「全部」）时，'' 显示为该选项
 * - 键盘：↑ ↓ 移动、回车选中、空格开关、Esc 收起；多选可搜索时退格删掉最后一项
 * - 收起时选项渲染在隐藏容器里，用来取选中项的文字
 * - #prefix：框里文字前面的内容（如选中项的头像），由使用方按选中值渲染
 */
import {computed, h, nextTick, onBeforeUnmount, provide, ref, shallowReactive, useTemplateRef, watch, type FunctionalComponent} from 'vue'
import {PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot} from 'reka-ui'
import {ChevronDown, CircleX, LoaderCircle, Search, X} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import DooInput from './DooInput.vue'
import DooSheet from './DooSheet.vue'
import type {ButtonSize} from './button'
import type {ChoiceValue} from './choice'
import {MENU_CLASS, menuMaxHeight} from './dropdown'
import {INPUT_SIZES, inputBoxClass, useFieldError} from './input'
import {useLayer} from './layer/stack'
import {COLLISION_PADDING, hostZIndex} from './popper'
import {selectKey, type SelectContext, type SelectOption} from './select'
import {toast} from './toast'
import {useNarrow} from './viewport'
import {$L} from '@/i18n'

type SelectValue = ChoiceValue | ChoiceValue[]

const LIST_MAX_HEIGHT = 280
const REMOTE_DELAY = 300

const {size = 'default', max = 0, ...props} = defineProps<{
    multiple?: boolean
    /** 多选最多选几项；0 为不限 */
    max?: number
    placeholder?: string
    clearable?: boolean
    filterable?: boolean
    remoteMethod?: (query: string) => void
    loading?: boolean
    notFoundText?: string
    size?: ButtonSize
    disabled?: boolean
}>()

const model = defineModel<SelectValue>()

defineSlots<{
    default?(): unknown
    /** 框里文字前面的内容（如选中员工的头像） */
    prefix?(): unknown
}>()

const narrow = useNarrow()
const box = useTemplateRef<HTMLElement>('box')
const input = useTemplateRef<HTMLInputElement>('input')
const sheetInput = useTemplateRef<InstanceType<typeof DooInput>>('sheetInput')
const open = ref(false)
const focused = ref(false)
const error = useFieldError()
const query = ref('')
const activeId = ref<number>()
const options = shallowReactive(new Set<SelectOption>())
// 选中项的文字：远程搜索换掉选项后仍能显示
const labelCache = new Map<ChoiceValue, string>()
const zIndex = ref(0)
let remoteTimer: ReturnType<typeof setTimeout> | undefined

const placeholderText = computed(() => props.placeholder || $L('请选择'))
// 宽屏的搜索框在选择框里，窄屏在底部面板里
const inlineFilter = computed(() => props.filterable && !narrow.value)
const values = computed<ChoiceValue[]>(() => {
    if (props.multiple) {
        return Array.isArray(model.value) ? model.value : []
    }
    if (model.value === null || model.value === undefined) {
        return []
    }
    // '' 是清空值；有 value 为 '' 的选项（如「全部」）时当作选中它
    if (model.value === '' && ![...options].some(option => option.value === '')) {
        return []
    }
    return [model.value as ChoiceValue]
})
const hasValue = computed(() => values.value.length > 0)
const selectedItems = computed(() => values.value.map(value => ({
    value,
    label: labelOf(value),
    disabled: Boolean(findOption(value)?.disabled),
})))
const selectedLabel = computed(() => selectedItems.value.map(item => item.label).join(', '))
const inputText = computed(() => open.value || props.multiple ? query.value : selectedLabel.value)
const inputPlaceholder = computed(() => {
    if (props.multiple) {
        return hasValue.value ? '' : placeholderText.value
    }
    return hasValue.value ? selectedLabel.value : placeholderText.value
})
const showClear = computed(() => props.clearable && hasValue.value && model.value !== '' && !props.disabled)
const isEmpty = computed(() => ![...options].some(option => option.matched))

const {zIndex: layerZIndex} = useLayer(computed(() => open.value && !narrow.value), {onBack: close})
watch(open, value => {
    if (value) {
        zIndex.value = Math.max(layerZIndex.value, hostZIndex(box.value) + 1)
    }
})

function findOption(value: ChoiceValue) {
    for (const option of options) {
        if (option.value === value) {
            return option
        }
    }
    return undefined
}

function labelOf(value: ChoiceValue): string {
    return findOption(value)?.text || labelCache.get(value) || String(value)
}

watch([() => [...options].map(option => option.text), values], () => {
    for (const value of values.value) {
        const text = findOption(value)?.text
        if (text) {
            labelCache.set(value, text)
        }
    }
}, {immediate: true})

// 能用键盘移到的项（显示中、没禁用），按页面上的先后顺序
function navigableOptions(): SelectOption[] {
    return [...options]
        .filter(option => option.matched && !option.disabled && option.el?.isConnected)
        .sort((a, b) => a.el!.compareDocumentPosition(b.el!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
}

function setActive(option: SelectOption | undefined) {
    activeId.value = option?.id
    option?.el?.scrollIntoView({block: 'nearest'})
}

function moveActive(step: number) {
    const list = navigableOptions()
    if (list.length === 0) {
        return
    }
    const index = list.findIndex(option => option.id === activeId.value)
    const next = index === -1 ? (step > 0 ? 0 : list.length - 1) : (index + step + list.length) % list.length
    setActive(list[next])
}

function show() {
    if (props.disabled || open.value) {
        return
    }
    query.value = ''
    open.value = true
    // 列表挂上后再高亮已选的第一项（没有就第一项）并滚到可见处
    void nextTick(() => requestAnimationFrame(() => {
        const list = navigableOptions()
        setActive(list.find(option => values.value.includes(option.value)) ?? list[0])
        if (narrow.value && props.filterable) {
            sheetInput.value?.focus()
        }
    }))
}

function close() {
    if (!open.value) {
        return
    }
    open.value = false
    activeId.value = undefined
    if (query.value) {
        query.value = ''
        props.remoteMethod?.('')
    }
}

function toggle() {
    if (open.value) {
        // 可输入的选择框里点击是在移光标，不收起
        if (!inlineFilter.value) {
            close()
        }
    } else {
        show()
    }
}

function choose(option: SelectOption) {
    if (option.disabled) {
        return
    }
    if (props.multiple) {
        toggleValue(option.value)
        if (query.value) {
            onQuery('')
        }
        if (inlineFilter.value) {
            input.value?.focus()
        }
        return
    }
    close()
    if (option.value !== model.value) {
        model.value = option.value
    }
}

function toggleValue(value: ChoiceValue) {
    if (findOption(value)?.disabled) {
        return
    }
    const list = [...values.value]
    const index = list.indexOf(value)
    if (index > -1) {
        list.splice(index, 1)
    } else if (max && list.length >= max) {
        toast.warning($L('最多选择(*)项', max))
        return
    } else {
        list.push(value)
    }
    model.value = list
}

function clear() {
    model.value = props.multiple ? values.value.filter(value => findOption(value)?.disabled) : ''
}

function onQuery(text: string) {
    query.value = text
    show()
    if (props.remoteMethod) {
        clearTimeout(remoteTimer)
        remoteTimer = setTimeout(() => props.remoteMethod?.(text.trim()), REMOTE_DELAY)
    } else {
        void nextTick(() => setActive(navigableOptions()[0]))
    }
}

onBeforeUnmount(() => clearTimeout(remoteTimer))

function onBoxMousedown(event: MouseEvent) {
    if (inlineFilter.value && event.target !== input.value) {
        event.preventDefault()
        input.value?.focus()
    }
}

function focus() {
    (input.value ?? box.value)?.focus()
}

function onKeydown(event: KeyboardEvent) {
    if (props.disabled || event.isComposing) {
        return
    }
    let handled = true
    switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
            if (open.value) {
                moveActive(event.key === 'ArrowDown' ? 1 : -1)
            } else {
                show()
            }
            break
        case 'Enter':
            if (!open.value) {
                show()
            } else {
                const option = navigableOptions().find(item => item.id === activeId.value)
                if (option) {
                    choose(option)
                }
            }
            break
        case ' ':
            // 搜索框里空格照常输入
            if (inlineFilter.value) {
                handled = false
            } else {
                toggle()
            }
            break
        case 'Backspace':
            handled = false
            if (props.multiple && inlineFilter.value && !query.value && hasValue.value) {
                const removable = [...values.value].reverse().find(value => !findOption(value)?.disabled)
                if (removable !== undefined) {
                    toggleValue(removable)
                }
            }
            break
        case 'Tab':
            close()
            handled = false
            break
        default:
            handled = false
    }
    if (handled) {
        // 拦下回车，免得弹窗里的回车提交表单
        event.preventDefault()
        event.stopPropagation()
    }
}

// 点在选择框上交给它自己的点击开关，不当作点外面
function onInteractOutside(event: Event) {
    const target = event.target as Node | null
    if (target && box.value?.contains(target)) {
        event.preventDefault()
    }
}

const context: SelectContext = {
    narrow,
    query,
    remote: computed(() => !!props.remoteMethod),
    activeId,
    isSelected: value => values.value.includes(value),
    register(option) {
        options.add(option)
        return () => {
            options.delete(option)
            if (activeId.value === option.id) {
                activeId.value = undefined
            }
        }
    },
    choose,
    hover(option) {
        if (!option.disabled) {
            activeId.value = option.id
        }
    },
}

provide(selectKey, context)

// 列表末尾的加载中 / 无数据
const ListStatus: FunctionalComponent = () => {
    if (!props.loading && !isEmpty.value) {
        return null
    }
    const content = props.loading
        ? h(DooIcon, {icon: LoaderCircle, class: 'animate-spin-slow text-[18px]'})
        : props.notFoundText || $L('暂无数据')
    return h('div', {class: 'flex min-h-[60px] items-center justify-center px-3 text-[13px] text-text-3'}, [content])
}

defineExpose({focus})
</script>

<template>
    <div class="flex w-full min-w-0 align-middle" :class="INPUT_SIZES[size]" @keydown="onKeydown">
        <PopoverRoot :open="open && !narrow" @update:open="value => value || close()">
            <PopoverAnchor as-child>
                <div
                    ref="box"
                    role="combobox"
                    aria-haspopup="listbox"
                    :aria-expanded="open"
                    :aria-disabled="disabled || undefined"
                    :tabindex="disabled || inlineFilter ? undefined : 0"
                    class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 outline-none select-none"
                    :class="[
                        inputBoxClass({disabled, focused: focused || open, error}),
                        multiple && 'h-auto! min-h-(--input-height) flex-wrap gap-1 py-1 touch:gap-1.5 touch:py-1.5',
                    ]"
                    @mousedown="onBoxMousedown"
                    @click="toggle"
                    @focus="focused = true"
                    @blur="focused = false"
                >
                    <span v-if="$slots.prefix" class="flex shrink-0 items-center"><slot name="prefix" /></span>
                    <template v-if="multiple">
                        <span
                            v-for="item in selectedItems"
                            :key="String(item.value)"
                            class="inline-flex h-[22px] max-w-full items-center gap-0.5 rounded-[4px] bg-fill pl-2 text-[12px] leading-[22px] touch:h-7 touch:rounded-[6px] touch:pl-2.5 touch:text-[14px] touch:leading-7"
                            :class="disabled || item.disabled ? 'pr-2' : 'pr-1'"
                        >
                            <span class="truncate">{{ item.label }}</span>
                            <i v-if="!disabled && !item.disabled" class="flex cursor-pointer text-[12px] text-text-3 hover:text-text touch:text-[14px]" @mousedown.prevent @click.stop="toggleValue(item.value)">
                                <DooIcon :icon="X" />
                            </i>
                        </span>
                    </template>
                    <input
                        v-if="inlineFilter"
                        ref="input"
                        class="h-full w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit outline-none placeholder:text-input-placeholder"
                        :class="[focused || open ? 'cursor-text' : 'cursor-[inherit]', multiple && 'h-[22px]! basis-10 touch:h-7!']"
                        :value="inputText"
                        :placeholder="inputPlaceholder"
                        :disabled="disabled"
                        autocomplete="off"
                        @input="onQuery(($event.target as HTMLInputElement).value)"
                        @focus="focused = true"
                        @blur="focused = false"
                    >
                    <span
                        v-else-if="!multiple || !hasValue"
                        class="min-w-0 flex-1 truncate"
                        :class="[!hasValue && 'text-input-placeholder', multiple && 'h-[22px] basis-10 leading-[22px] touch:h-7 touch:leading-7']"
                    >
                        {{ hasValue ? selectedLabel : placeholderText }}
                    </span>
                    <span class="flex shrink-0 items-center text-[16px] text-text-3 touch:text-[18px]" :class="multiple && 'ml-auto'">
                        <i v-if="showClear" class="flex cursor-pointer text-text-4 transition-colors duration-200 hover:text-text-2" @mousedown.prevent @click.stop="clear">
                            <DooIcon :icon="CircleX" />
                        </i>
                        <DooIcon v-else :icon="ChevronDown" class="transition-transform duration-200 motion-reduce:transition-none" :class="open && 'rotate-180'" />
                    </span>
                </div>
            </PopoverAnchor>
            <PopoverPortal>
                <PopoverContent
                    :class="[MENU_CLASS, 'min-w-(--reka-popper-anchor-width) max-w-[min(400px,calc(100vw-16px))]']"
                    :style="{zIndex, maxHeight: menuMaxHeight(LIST_MAX_HEIGHT)}"
                    side="bottom"
                    align="start"
                    :side-offset="4"
                    :collision-padding="COLLISION_PADDING"
                    hide-when-detached
                    @open-auto-focus.prevent
                    @close-auto-focus.prevent
                    @interact-outside="onInteractOutside"
                >
                    <!-- PopoverContent 自己固定是 role=dialog，列表角色放里层 -->
                    <div role="listbox" :aria-multiselectable="multiple || undefined">
                        <slot />
                        <ListStatus />
                    </div>
                </PopoverContent>
            </PopoverPortal>
        </PopoverRoot>
        <DooSheet :open="open && narrow" :title="placeholderText" @update:open="value => value || close()">
            <template v-if="multiple" #action>
                <span @click="close">{{ $L('完成') }}</span>
            </template>
            <template v-if="filterable" #header>
                <div class="shrink-0 px-4 pb-2">
                    <DooInput ref="sheetInput" :model-value="query" type="search" :placeholder="$L('搜索')" clearable @update:model-value="value => onQuery(String(value))">
                        <template #prefix><DooIcon :icon="Search" /></template>
                    </DooInput>
                </div>
            </template>
            <div role="listbox" :aria-multiselectable="multiple || undefined" class="px-2 pb-2">
                <slot />
                <ListStatus />
            </div>
        </DooSheet>
        <div v-if="!open" hidden>
            <slot />
        </div>
    </div>
</template>
