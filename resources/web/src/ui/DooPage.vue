<script setup lang="ts">
/**
 * 分页：v-model:current 为当前页（从 1 开始），v-model:page-size 为每页条数；默认靠右排列，要居中给组件加 justify-center
 *
 * <DooPage v-model:current="page" v-model:page-size="pageSize" :total="total" show-total show-sizer @update:current="load" />
 *
 * - 首页、末页常显，当前页前后各 2 页，中间断开处显示省略号
 * - show-total 左侧显示「共 N 条」，show-sizer 右侧选每页条数（选项为 page-size-opts），show-elevator 右侧输入页码跳转
 * - simple：只有上一页、页码输入框 / 总页数、下一页；窄屏一行放不下完整页码，自动用 simple
 * - 改每页条数后当前页超出总页数时，当前页改成最后一页
 */
import {computed} from 'vue'
import {ChevronLeft, ChevronRight} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import DooOption from './DooOption.vue'
import DooSelect from './DooSelect.vue'
import {pageCount, pageItems} from './page'
import {useNarrow} from './viewport'
import {$L} from '@/i18n'

const {total = 0, pageSizeOpts = [10, 20, 30, 50, 100], ...props} = defineProps<{
    total?: number
    pageSizeOpts?: number[]
    simple?: boolean
    disabled?: boolean
    showTotal?: boolean
    showSizer?: boolean
    showElevator?: boolean
}>()

const current = defineModel<number>('current', {default: 1})
const pageSize = defineModel<number>('pageSize', {default: 10})

const narrow = useNarrow()
const compact = computed(() => props.simple || narrow.value)
const pages = computed(() => pageCount(total, pageSize.value))
const page = computed(() => Math.min(Math.max(1, current.value), pages.value))
const items = computed(() => pageItems(page.value, pages.value))

function go(value: number) {
    const target = Math.min(Math.max(1, value), pages.value)
    if (!props.disabled && target !== page.value) {
        current.value = target
    }
}

function jump(event: Event) {
    const input = event.target as HTMLInputElement
    const value = parseInt(input.value)
    if (value > 0) {
        go(value)
    }
    input.value = compact.value ? `${page.value}` : ''
}

function changeSize(value: unknown) {
    pageSize.value = Number(value)
    const max = pageCount(total, pageSize.value)
    if (current.value > max) {
        current.value = max
    }
}

const ITEM = [
    'inline-flex h-(--control-height-md) min-w-(--control-height-md) cursor-pointer items-center justify-center rounded-(--control-radius-md) px-1.5',
    'disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
]
const NORMAL = 'text-text-2 enabled:hover:bg-fill-hover enabled:hover:text-text disabled:text-text-4'
const ACTIVE = 'bg-primary-soft font-medium text-primary-text enabled:hover:bg-primary-soft-hover disabled:opacity-60'
// 触屏下字号 16，iOS 聚焦时不放大页面
const INPUT = [
    'h-(--control-height-sm) w-12 rounded-(--control-radius-sm) border border-border bg-input-bg px-1.5 text-center text-[13px] text-text outline-none transition-[border-color,box-shadow] duration-150',
    'hover:border-input-border-hover focus:border-input-border-focus focus:shadow-[0_0_0_3px_var(--color-focus-ring-soft)]',
    'disabled:cursor-not-allowed disabled:bg-input-bg-disabled disabled:text-text-4 touch:w-14 touch:text-[16px]',
]
</script>

<template>
    <nav class="flex flex-wrap items-center justify-end gap-1 text-[14px] text-text-2 tabular-nums touch:text-[16px]" :aria-label="$L('分页')">
        <span v-if="showTotal && !compact" class="mr-2">{{ $L('共(*)条', total) }}</span>
        <button
            type="button"
            :class="[ITEM, NORMAL, 'text-[16px] touch:text-[20px]']"
            :disabled="disabled || page <= 1"
            :aria-label="$L('上一页')"
            @click="go(page - 1)"
        >
            <DooIcon :icon="ChevronLeft" />
        </button>
        <span v-if="compact" class="mx-1 inline-flex items-center gap-1.5">
            <input
                :class="INPUT"
                :value="page"
                :disabled="disabled"
                inputmode="numeric"
                :aria-label="$L('页码')"
                @keydown.enter="jump"
                @blur="jump"
            >
            <span class="text-text-3">/</span>
            <span>{{ pages }}</span>
        </span>
        <template v-else>
            <template v-for="(item, index) in items" :key="item === 'more' ? `more-${index}` : item">
                <span v-if="item === 'more'" class="min-w-6 text-center tracking-[1px] text-text-3">…</span>
                <button
                    v-else
                    type="button"
                    :class="[ITEM, item === page ? ACTIVE : NORMAL]"
                    :disabled="disabled"
                    :aria-current="item === page ? 'page' : undefined"
                    @click="go(item)"
                >
                    {{ item }}
                </button>
            </template>
        </template>
        <button
            type="button"
            :class="[ITEM, NORMAL, 'text-[16px] touch:text-[20px]']"
            :disabled="disabled || page >= pages"
            :aria-label="$L('下一页')"
            @click="go(page + 1)"
        >
            <DooIcon :icon="ChevronRight" />
        </button>
        <template v-if="!compact">
            <!-- DooSelect 自身铺满父级，外面这层按内容定宽，限最大宽度 -->
            <span v-if="showSizer" class="ml-2 inline-flex max-w-32 touch:max-w-36">
                <DooSelect :model-value="pageSize" size="small" :disabled="disabled" @update:model-value="changeSize">
                    <DooOption v-for="size in pageSizeOpts" :key="size" :value="size" :label="$L('(*) 条/页', size)" />
                </DooSelect>
            </span>
            <span v-if="showElevator" class="ml-2 inline-flex items-center gap-1.5 whitespace-nowrap">
                {{ $L('跳至') }}
                <input
                    :class="INPUT"
                    :disabled="disabled"
                    inputmode="numeric"
                    :aria-label="$L('页码')"
                    @keydown.enter="jump"
                >
            </span>
        </template>
    </nav>
</template>
