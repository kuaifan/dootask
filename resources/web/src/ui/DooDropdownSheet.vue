<script setup lang="ts">
/**
 * DooDropdown 在窄屏的样子：底部操作面板，只在 DooDropdown 里用
 * - 整行可点、按下变暗；危险项红色；divided 在该项上方画一条细分隔线（1px 压到 0.5 接近原生细线，深色用 fill 比 separator 深一档、压细后仍看得见，左右各留 20 与文字对齐、上下各留 6，宫格不画）；底部一个灰底圆角的「取消」按钮（顶部拖动条由 DooSheet 提供）
 * - 有子菜单的项点了在面板里推进一层，顶部出现返回
 * - #header 放在第一层的菜单项上方（DooDropdown 的 #header 传进来）
 * - grid：第一层排成宫格（50 灰底圆角图标块下面写名称，每格 71 宽从左往右排满换行，如胶囊菜单），忽略分组小标题；没给图标的项只写名称
 *   gridTitle：宫格上方的小标题（如胶囊菜单写当前应用名称）
 */
import {Comment, computed, inject, ref, watch, type FunctionalComponent} from 'vue'
import {Check, ChevronLeft, ChevronRight} from 'lucide-vue-next'
import DooColorSwatch from './DooColorSwatch.vue'
import DooIcon from './DooIcon.vue'
import DooSheet from './DooSheet.vue'
import {dropdownKey, type DropdownEntry, type DropdownGroup, type DropdownOption} from './dropdown'
import {$L} from '@/i18n'

const {items, grid = false, gridTitle} = defineProps<{
    items: DropdownEntry[]
    grid?: boolean
    gridTitle?: string
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    select: [item: DropdownOption]
}>()

defineSlots<{
    header?(): unknown
}>()

const context = inject(dropdownKey)!

// 推进去的上级项，最后一个是当前这一层
const path = ref<DropdownOption[]>([])
const forward = ref(true)
const parent = computed(() => path.value.at(-1))
const entries = computed(() => parent.value?.children ?? items)
const tiles = computed(() => grid && !parent.value ? entries.value.filter((entry): entry is DropdownOption => !isGroup(entry)) : null)

watch(open, value => {
    if (value) {
        path.value = []
    }
})

function isGroup(entry: DropdownEntry): entry is DropdownGroup {
    return 'group' in entry
}

function choose(item: DropdownOption) {
    if (item.disabled) {
        return
    }
    if (item.children) {
        forward.value = true
        path.value = [...path.value, item]
        return
    }
    emit('select', item)
}

function back() {
    forward.value = false
    path.value = path.value.slice(0, -1)
}

// 项的内容：使用方的 #item 插槽对这一项没输出内容时，按默认画
const ItemContent: FunctionalComponent<{item: DropdownOption}> = ({item}, {slots}) => {
    const nodes = context.renderItem(item)
    return nodes?.some(node => node.type !== Comment) ? nodes : slots.default?.()
}
</script>

<template>
    <DooSheet v-model:open="open">
        <template v-if="parent" #header>
            <div class="relative flex h-11 shrink-0 items-center px-2">
                <button type="button" class="relative z-1 flex h-full cursor-pointer items-center gap-0.5 pr-3 pl-1 text-[16px] text-primary-text active:opacity-60" @click="back">
                    <DooIcon :icon="ChevronLeft" class="text-[24px]" />
                    {{ $L('返回') }}
                </button>
                <span class="absolute inset-x-24 truncate text-center text-[16px] font-semibold">{{ parent.label }}</span>
            </div>
        </template>
        <div class="overflow-x-hidden">
            <Transition
                mode="out-in"
                enter-active-class="transition-[opacity,translate] duration-200 ease-out"
                leave-active-class="transition-[opacity,translate] duration-150 ease-in"
                :enter-from-class="forward ? 'translate-x-1/4 opacity-0' : '-translate-x-1/4 opacity-0'"
                :leave-to-class="forward ? '-translate-x-1/4 opacity-0' : 'translate-x-1/4 opacity-0'"
            >
                <div :key="path.length" role="menu" :class="tiles ? 'pt-1' : 'py-1'">
                    <slot v-if="!parent" name="header" />
                    <div v-if="tiles && gridTitle" class="truncate px-4.5 pt-4 text-[12px] leading-4 text-text-3">{{ gridTitle }}</div>
                    <div v-if="tiles" class="flex flex-wrap gap-y-[27px] px-[7.5px] pb-5" :class="gridTitle ? 'pt-3' : 'pt-6'">
                        <div
                            v-for="(entry, index) in tiles"
                            :key="index"
                            role="menuitem"
                            :aria-disabled="entry.disabled || undefined"
                            class="group/tile flex w-[71px] flex-col items-center gap-2.5 select-none"
                            :class="entry.disabled ? 'text-text-4' : ['cursor-pointer', entry.danger ? 'text-danger-text' : 'text-text']"
                            @click="choose(entry)"
                        >
                            <span class="flex size-12.5 items-center justify-center rounded-[12px] bg-fill" :class="!entry.disabled && 'group-active/tile:bg-fill-pressed'">
                                <DooIcon v-if="entry.icon" :icon="entry.icon" class="text-[24px]" :class="!entry.danger && !entry.disabled && 'text-text-2'" />
                            </span>
                            <span class="max-w-full truncate px-0.5 text-[11px] leading-3.5">{{ entry.label }}</span>
                        </div>
                    </div>
                    <template v-for="(entry, index) in tiles ? [] : entries" :key="index">
                        <div v-if="entry.divided && index > 0" role="separator" class="mx-5 my-1.5 h-px scale-y-50 bg-separator dark:bg-fill" />
                        <div
                            v-if="isGroup(entry)"
                            class="px-5 pt-3 pb-1 text-[13px] leading-5 text-text-3"
                        >
                            {{ entry.group }}
                        </div>
                        <div
                            v-else
                            role="menuitem"
                            :aria-disabled="entry.disabled || undefined"
                            class="relative flex min-h-13 items-center gap-3 px-5 text-[16px] select-none"
                            :class="entry.disabled ? 'text-text-4' : ['cursor-pointer active:bg-fill', entry.danger ? 'text-danger-text' : 'text-text']"
                            @click="choose(entry)"
                        >
                            <ItemContent :item="entry">
                                <DooIcon v-if="entry.icon" :icon="entry.icon" class="text-[20px]" :class="!entry.danger && !entry.disabled && 'text-text-2'" />
                                <component :is="entry.avatar" v-else-if="entry.avatar" />
                                <DooColorSwatch v-else-if="entry.color" :color="entry.color" class="text-[20px]" />
                                <span class="min-w-0 flex-1 truncate">{{ entry.label }}</span>
                                <span v-if="entry.hint" class="text-[14px] text-text-3">{{ entry.hint }}</span>
                            </ItemContent>
                            <DooIcon v-if="entry.children" :icon="ChevronRight" class="text-[18px] text-text-3" />
                            <DooIcon v-else-if="entry.checked" :icon="Check" class="text-[20px] text-primary-text" />
                        </div>
                    </template>
                </div>
            </Transition>
        </div>
        <template #footer>
            <button type="button" class="mx-4 mt-2 mb-4 h-11.5 shrink-0 cursor-pointer rounded-[12px] bg-fill text-[16px] text-text active:bg-fill-pressed" @click="open = false">
                {{ $L('取消') }}
            </button>
        </template>
    </DooSheet>
</template>
