<script setup lang="ts">
/**
 * 浮层栈里的对话框（dialog.confirm / info / success / warning / error / input），由 LayerHost 渲染
 * - 宽屏：图标在标题左侧、正文左对齐、按钮靠右
 * - 窄屏：与 App 对话框一致，图标在标题上方、文字居中、胶囊按钮；两个按钮放不下或三个及以上时竖排（操作在上、取消在最下）
 * - 回车：焦点在按钮上时交给按钮；输入框多行时换行；其余按确定
 * - Esc、返回：确认框、输入框按取消，提示框按唯一的按钮；等结果期间、persistent 时不响应
 */
import {computed, nextTick, provide, ref, useTemplateRef} from 'vue'
import {useWindowSize} from '@vueuse/core'
import {DialogContent, DialogPortal, DialogRoot, DialogTitle} from 'reka-ui'
import {Check, CircleAlert, CircleCheck, CircleQuestionMark, CircleX, Info, TriangleAlert, X} from 'lucide-vue-next'
import DooButton from '../DooButton.vue'
import DooCheckbox from '../DooCheckbox.vue'
import DooIcon from '../DooIcon.vue'
import {buttonLookKey, type ButtonLook, type ButtonType} from '../button'
import type {DialogAction, DialogItem} from '../dialog'
import {useLayer} from './stack'
import {useNarrow} from '../viewport'
import {$L} from '@/i18n'

const {item} = defineProps<{
    item: DialogItem
}>()

const emit = defineEmits<{
    /** 退场动画播完 */
    removed: []
}>()

// 结果在这之内回来就不转圈（多数确定立刻就回，避免闪一下），与 App 一致
const SPIN_DELAY = 150
// 窄屏卡片宽 min(300, 屏宽 − 48)，左右内边距 20，按钮间距 10，按钮文字 16px
const NARROW_WIDTH = 300
const NARROW_SIDE_GAP = 24
const NARROW_PADDING_X = 20
const NARROW_BUTTON_GAP = 10
const NARROW_BUTTON_FONT = 16

const WIDE_ICONS = {confirm: CircleQuestionMark, info: Info, success: CircleCheck, warning: CircleAlert, error: CircleX}
const WIDE_ICON_COLORS = {confirm: 'text-warning', info: 'text-primary', success: 'text-success', warning: 'text-warning', error: 'text-danger'}
// 窄屏确认框不带图标（同 App）
const NARROW_ICONS = {info: Info, success: Check, warning: TriangleAlert, error: X}
const NARROW_ICON_COLORS = {
    info: 'bg-info-soft text-info-text',
    success: 'bg-success-soft text-success-text',
    warning: 'bg-warning-soft text-warning-text',
    error: 'bg-danger-soft text-danger-text',
}

const narrow = useNarrow()
const {width: windowWidth} = useWindowSize()
const card = useTemplateRef<HTMLElement>('card')
const field = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('field')
const value = ref(item.kind === 'input' ? item.value : '')
const checked = ref(item.kind === 'message' ? !!item.checkbox?.checked : false)
// 正在等确定的结果（期间按钮都不响应，也关不掉）；超过 SPIN_DELAY 才转圈
const loading = ref(false)
const spinning = ref(false)

const open = computed(() => item.open)
const {zIndex, onEscape} = useLayer(open, () => ({mask: true, onBack: back}))

const narrowWidth = computed(() => Math.min(NARROW_WIDTH, windowWidth.value - NARROW_SIDE_GAP * 2))

// 估算按钮文字宽度（中日韩字符按一个字号，其余按 0.6 个）
function textWidth(text: string) {
    let width = 0
    for (const char of text) {
        width += char.codePointAt(0)! >= 0x2e80 ? 1 : 0.6
    }
    return width * NARROW_BUTTON_FONT
}

interface DialogButton {
    action: DialogAction
    text: string
    type: ButtonType
}

const buttons = computed<DialogButton[]>(() => {
    const list: DialogButton[] = [{action: 'ok', text: item.okText, type: item.okType}]
    if (item.kind === 'input' || item.cancelable) {
        if (item.kind === 'message' && item.extraText) {
            list.push({action: 'extra', text: item.extraText, type: 'default'})
        }
        list.push({action: 'cancel', text: item.cancelText, type: 'default'})
    }
    return list
})

// 宽屏：确定在右；有次要按钮时左边放次要按钮，取消改由右上角的关闭按钮
const wideButtons = computed(() => {
    const [ok, ...rest] = buttons.value
    return rest.length ? [rest[0]!, ok!] : [ok!]
})

// 窄屏：两个按钮且放得下时横排（取消在左）；三个以上或放不下时竖排铺满（操作在上、取消在最下）
const vertical = computed(() => {
    const half = (narrowWidth.value - NARROW_PADDING_X * 2 - NARROW_BUTTON_GAP) / 2
    const list = buttons.value
    return list.length > 2 || (list.length === 2 && list.some(({text}) => textWidth(text) + 32 > half))
})
const narrowButtons = computed(() => {
    const cancels = buttons.value.filter(({action}) => action === 'cancel')
    const actions = buttons.value.filter(({action}) => action !== 'cancel')
    return vertical.value ? [...actions, ...cancels] : [...cancels, ...actions]
})

const look = computed<ButtonLook>(() => narrow.value ? (vertical.value ? 'narrow-quiet' : 'narrow') : 'dialog')
provide(buttonLookKey, look)

async function run(task: () => void | Promise<void>) {
    loading.value = true
    const timer = setTimeout(() => {
        spinning.value = true
    }, SPIN_DELAY)
    try {
        await task()
    } catch {
        // 失败留着，错误提示已由 waitOk 给出
    } finally {
        clearTimeout(timer)
        loading.value = false
        spinning.value = false
    }
}

function press(action: DialogAction) {
    if (loading.value || !item.open) {
        return
    }
    if (item.kind === 'input') {
        void run(() => action === 'ok' ? item.submit(value.value) : item.cancel())
    } else {
        void run(() => item.press(action, checked.value))
    }
}

function back() {
    if (item.kind === 'message' && item.persistent) {
        return
    }
    press(item.kind === 'message' && !item.cancelable ? 'ok' : 'cancel')
}

function onEnter(event: KeyboardEvent) {
    const target = event.target
    if (event.isComposing || target instanceof HTMLButtonElement || target instanceof HTMLTextAreaElement) {
        return
    }
    event.preventDefault()
    press('ok')
}

// 聚焦卡片本身（不给按钮套上焦点框）：回车即确定，Tab 进到按钮；输入框 autofocus 时聚焦输入框
function onOpenAutoFocus(event: Event) {
    event.preventDefault()
    void nextTick(() => {
        if (item.kind === 'input' && item.autofocus && field.value) {
            field.value.focus({preventScroll: true})
            field.value.setSelectionRange(field.value.value.length, field.value.value.length)
        } else {
            card.value?.focus({preventScroll: true})
        }
        autosize()
    })
}

// 多行：3–6 行随内容增高（上下限由样式给出）
function autosize() {
    const el = field.value
    if (el instanceof HTMLTextAreaElement) {
        el.style.height = 'auto'
        el.style.height = `${el.scrollHeight}px`
    }
}

function clear() {
    value.value = ''
    field.value?.focus()
}
</script>

<template>
    <DialogRoot :open="item.open">
        <DialogPortal>
            <DialogContent
                class="group/dialog fixed inset-0 flex overflow-auto overscroll-contain outline-none data-[state=closed]:animate-modal-hold-out data-[state=open]:animate-modal-hold-in"
                :class="narrow ? 'items-center justify-center pt-[calc(var(--layer-top)+24px)] pb-[calc(var(--safe-bottom)+24px)]' : 'px-4 py-6'"
                :style="{zIndex}"
                :aria-describedby="undefined"
                @escape-key-down="onEscape"
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
                @open-auto-focus="onOpenAutoFocus"
                @keydown.enter="onEnter"
            >
                <!-- 卡片随退场动画播完一起移除，这时再从列表里删掉；will-change-transform 保持合成层稳定，避免进场缩放结束释放层时 macOS Chrome 文字 0.5px 水平回弹 -->
                <div
                    ref="card"
                    tabindex="-1"
                    class="relative bg-surface shadow-lg outline-none will-change-transform"
                    :class="narrow
                        ? 'my-auto rounded-dialog px-5 pt-6 pb-5 text-center group-data-[state=closed]/dialog:animate-modal-narrow-out group-data-[state=open]/dialog:animate-modal-narrow-in'
                        : 'm-auto w-[416px] max-w-full rounded-[18px] px-8 py-[22px] group-data-[state=closed]/dialog:animate-modal-wide-out group-data-[state=open]/dialog:animate-modal-wide-in'"
                    :style="narrow ? {width: `${narrowWidth}px`} : undefined"
                    @vue:unmounted="emit('removed')"
                >
                    <!-- 标题与正文 -->
                    <template v-if="narrow">
                        <div v-if="item.kind === 'message' && item.type !== 'confirm'" class="mx-auto mb-3 flex size-11 items-center justify-center rounded-full text-[24px]" :class="NARROW_ICON_COLORS[item.type]">
                            <DooIcon :icon="NARROW_ICONS[item.type]" :stroke-width="2" />
                        </div>
                        <DialogTitle class="text-[17px] leading-[23px] font-semibold break-words text-text">{{ item.title }}</DialogTitle>
                        <!-- eslint-disable-next-line vue/no-v-html -- 已转义，只保留 <br> 与 <b> -->
                        <div v-if="item.kind === 'message' && item.content" class="max-h-[45vh] overflow-y-auto pt-1.5 text-[14.5px] leading-[22px] break-words text-text-2 [&_b]:font-semibold" v-html="item.content" />
                    </template>
                    <template v-else-if="item.kind === 'message'">
                        <button
                            v-if="item.extraText"
                            type="button"
                            class="group/close absolute top-1 right-0.5 flex size-[38px] cursor-pointer items-center justify-center text-[24px] text-text-3"
                            :aria-label="$L('关闭')"
                            @click="press('cancel')"
                        >
                            <DooIcon :icon="X" :stroke-width="1.5" class="transition-transform duration-200 group-hover/close:-rotate-90" />
                        </button>
                        <div class="flex min-h-[42px] items-center pr-3">
                            <DooIcon :icon="WIDE_ICONS[item.type]" :stroke-width="2" solid class="mx-px text-[26px]" :class="WIDE_ICON_COLORS[item.type]" />
                            <DialogTitle class="ml-3 text-[16px] leading-6 font-medium text-text">{{ item.title }}</DialogTitle>
                        </div>
                        <!-- eslint-disable-next-line vue/no-v-html -- 已转义，只保留 <br> 与 <b> -->
                        <div v-if="item.content" class="pl-10 text-[14px] leading-[22px] break-all text-text-2" v-html="item.content" />
                    </template>
                    <DialogTitle v-else class="text-[16px] font-medium text-text">{{ item.title }}</DialogTitle>

                    <!-- 可选复选框：宽屏与正文左对齐；窄屏套灰底圆角块（同输入框）并左对齐；flex 容器消除 inline-flex 基线小数高度，避免进场缩放结束时像素抖动 -->
                    <div
                        v-if="item.kind === 'message' && item.checkbox"
                        class="flex flex-col items-start"
                        :class="narrow
                            ? 'mt-4 rounded-block bg-input-bg px-3.5 py-2.5 text-left'
                            : [item.content ? 'mt-3.5' : 'mt-1.5', 'pl-10']"
                    >
                        <DooCheckbox
                            :model-value="checked"
                            :disabled="loading"
                            @update:model-value="value => checked = !!value"
                        >
                            <span :class="item.checkbox.danger && !item.checkbox.tip ? 'text-danger-text' : undefined">
                                {{ item.checkbox.label }}
                            </span>
                        </DooCheckbox>
                        <p
                            v-if="item.checkbox.tip"
                            class="mt-1 pl-6 text-[12px] leading-[18px] break-words touch:pl-[30px] touch:text-[13px]"
                            :class="item.checkbox.danger ? 'text-danger-text' : 'text-text-3'"
                        >
                            {{ item.checkbox.tip }}
                        </p>
                    </div>

                    <!-- 输入框：灰底圆角块；窄屏字号 16（iOS 小于 16 聚焦会放大页面）；宽屏矮一档，悬停与聚焦用内阴影描边 -->
                    <div
                        v-if="item.kind === 'input'"
                        class="relative mt-4 flex rounded-block bg-input-bg text-left"
                        :class="[
                            item.multiline ? 'flex-col items-stretch' : 'items-center',
                            !narrow && 'transition-shadow duration-200 ease-in-out hover:shadow-[inset_0_0_0_1px_var(--color-input-border-hover)] focus-within:shadow-[inset_0_0_0_1px_var(--color-input-border-focus),0_0_0_2px_var(--color-focus-ring-soft)]!',
                        ]"
                    >
                        <textarea
                            v-if="item.multiline"
                            ref="field"
                            v-model="value"
                            rows="3"
                            class="resize-none border-0 bg-transparent px-3 py-2 text-text outline-none placeholder:text-input-placeholder"
                            :class="narrow
                                ? 'max-h-[calc(22px*6+16px)] min-h-[calc(22px*3+16px)] text-[16px] leading-[22px]'
                                : 'max-h-[calc(21px*6+16px)] min-h-[calc(21px*3+16px)] text-[14px] leading-[21px]'"
                            :placeholder="item.placeholder"
                            :maxlength="item.maxlength"
                            :readonly="loading"
                            @input="autosize"
                        />
                        <input
                            v-else
                            ref="field"
                            v-model="value"
                            type="text"
                            class="min-w-0 flex-1 border-0 bg-transparent px-3 text-text outline-none placeholder:text-input-placeholder"
                            :class="narrow ? 'h-11 text-[16px]' : 'h-10 text-[14px]'"
                            :inputmode="item.numeric ? 'numeric' : undefined"
                            :placeholder="item.placeholder"
                            :maxlength="item.maxlength"
                            :readonly="loading"
                        >
                        <button
                            v-if="!item.multiline && value && !loading"
                            type="button"
                            tabindex="-1"
                            class="flex w-9 shrink-0 cursor-pointer items-center justify-center text-text-4"
                            :class="narrow ? 'h-11 text-[18px]' : 'h-10 text-[16px]'"
                            :aria-label="$L('清空')"
                            @click="clear"
                        >
                            <DooIcon :icon="CircleX" :stroke-width="2" />
                        </button>
                        <span v-if="item.multiline && item.maxlength" class="self-end px-3 pb-1.5 text-[12px] text-text-3">{{ value.length }}/{{ item.maxlength }}</span>
                    </div>

                    <!-- 按钮 -->
                    <div v-if="!narrow" class="mt-[22px] flex justify-end gap-2.5">
                        <DooButton
                            v-for="button in wideButtons"
                            :key="button.action"
                            :type="button.type"
                            :loading="spinning && button.action === 'ok'"
                            :disabled="spinning && button.action !== 'ok'"
                            @click="press(button.action)"
                        >
                            {{ button.text }}
                        </DooButton>
                    </div>
                    <div v-else :class="vertical ? '-mb-2 mt-5 flex flex-col gap-1' : 'mt-[22px] grid auto-cols-[minmax(0,1fr)] grid-flow-col gap-2.5'">
                        <DooButton
                            v-for="button in narrowButtons"
                            :key="button.action"
                            :type="button.type"
                            :loading="spinning && button.action === 'ok'"
                            :disabled="spinning && button.action !== 'ok'"
                            @click="press(button.action)"
                        >
                            {{ button.text }}
                        </DooButton>
                    </div>
                </div>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
