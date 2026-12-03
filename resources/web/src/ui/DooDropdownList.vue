<script setup lang="ts">
/**
 * DooDropdown 的菜单项（子菜单递归用它自己），只在 DooDropdown 里用
 */
import {Comment, computed, inject, type FunctionalComponent} from 'vue'
import {MenuItem, MenuPortal, MenuSub, MenuSubContent, MenuSubTrigger} from 'reka-ui/internal'
import {Check, ChevronRight} from 'lucide-vue-next'
import DooColorSwatch from './DooColorSwatch.vue'
import DooIcon from './DooIcon.vue'
import {dropdownKey, MENU_AUTO_WIDTH, MENU_CLASS, menuMaxHeight, type DropdownEntry, type DropdownOption} from './dropdown'
import {COLLISION_PADDING} from './popper'

defineProps<{
    items: DropdownEntry[]
}>()

const context = inject(dropdownKey)!

// 项的内容：使用方的 #item 插槽对这一项没输出内容时，按默认画
const ItemContent: FunctionalComponent<{item: DropdownOption}> = ({item}, {slots}) => {
    const nodes = context.renderItem(item)
    return nodes?.some(node => node.type !== Comment) ? nodes : slots.default?.()
}

const ITEM_HEIGHT = {small: 'h-[30px]', default: 'h-[34px]', large: 'h-[38px]'}

const itemClass = computed(() => [
    'relative flex cursor-pointer items-center rounded-[6px] whitespace-nowrap outline-none select-none',
    'data-disabled:cursor-not-allowed data-disabled:text-text-4',
    context.narrow.value ? 'h-[42px] gap-2.5 px-3 text-[15px]' : [ITEM_HEIGHT[context.size.value], 'gap-2 px-2.5 text-[14px]'],
    // 触屏下菜单项高 44（与下拉候选项一致）、字号 16
    'touch:h-11 touch:text-[16px]',
])
const iconClass = computed(() => context.narrow.value ? 'text-[18px]' : 'text-[16px] touch:text-[18px]')
const subStyle = computed(() => ({
    zIndex: context.zIndex.value,
    maxHeight: menuMaxHeight(context.maxHeight.value),
}))

// 上方分隔线画在项外面（不占项的高亮区域）
const DIVIDED = 'mt-[9px] before:absolute before:inset-x-1.5 before:-top-[5px] before:h-px before:bg-separator'

function isGroup(entry: DropdownEntry): entry is {group: string, divided?: boolean} {
    return 'group' in entry
}
</script>

<template>
    <template v-for="(entry, index) in items" :key="index">
        <div
            v-if="isGroup(entry)"
            class="relative px-2.5 pt-1.5 pb-0.5 text-[12px] leading-[18px] text-text-3"
            :class="entry.divided && index > 0 && DIVIDED"
        >
            {{ entry.group }}
        </div>
        <MenuSub v-else-if="entry.children">
            <MenuSubTrigger
                :disabled="entry.disabled"
                :class="[itemClass, entry.divided && index > 0 && DIVIDED, 'text-text data-highlighted:bg-fill data-[state=open]:bg-fill touch:active:bg-fill']"
            >
                <ItemContent :item="entry">
                    <DooIcon v-if="entry.icon" :icon="entry.icon" :class="iconClass" class="text-text-2 in-data-disabled:text-inherit" />
                    <component :is="entry.avatar" v-else-if="entry.avatar" />
                    <DooColorSwatch v-else-if="entry.color" :color="entry.color" :class="iconClass" />
                    <span class="min-w-0 flex-1 truncate">{{ entry.label }}</span>
                    <span v-if="entry.hint" class="text-[12px] text-text-3">{{ entry.hint }}</span>
                </ItemContent>
                <DooIcon :icon="ChevronRight" class="text-[14px] text-text-3" />
            </MenuSubTrigger>
            <MenuPortal>
                <MenuSubContent
                    :class="[MENU_CLASS, MENU_AUTO_WIDTH]"
                    :style="subStyle"
                    :side-offset="4"
                    :collision-padding="COLLISION_PADDING"
                    @pointerenter="context.enter"
                    @pointerleave="context.leave"
                >
                    <DooDropdownList :items="entry.children" />
                </MenuSubContent>
            </MenuPortal>
        </MenuSub>
        <MenuItem
            v-else
            :disabled="entry.disabled"
            :class="[
                itemClass,
                entry.divided && index > 0 && DIVIDED,
                entry.danger ? 'text-danger-text data-highlighted:bg-danger-soft touch:active:bg-danger-soft' : 'text-text data-highlighted:bg-fill touch:active:bg-fill',
            ]"
            @select="context.select(entry, $event)"
        >
            <ItemContent :item="entry">
                <DooIcon v-if="entry.icon" :icon="entry.icon" :class="[iconClass, !entry.danger && 'text-text-2 in-data-disabled:text-inherit']" />
                <component :is="entry.avatar" v-else-if="entry.avatar" />
                <DooColorSwatch v-else-if="entry.color" :color="entry.color" :class="iconClass" />
                <span v-if="entry.image" class="flex min-w-0 flex-1 flex-col gap-1.5 py-1">
                    <span class="truncate">{{ entry.label }}</span>
                    <img :src="entry.image" alt="" class="size-25 rounded-sm object-cover">
                </span>
                <span v-else class="min-w-0 flex-1 truncate">{{ entry.label }}</span>
                <span v-if="entry.hint" class="text-[12px] text-text-3">{{ entry.hint }}</span>
            </ItemContent>
            <DooIcon v-if="entry.checked" :icon="Check" :class="iconClass" class="text-primary-text" />
        </MenuItem>
    </template>
</template>
