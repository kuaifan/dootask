<script setup lang="ts">
/**
 * DooCollapse 的一项：name 为标识；#title 是标题行（左侧自带箭头，标题里的按钮要 @click.stop 防止触发展开），默认插槽是展开后的内容
 * 内容始终渲染（收起时不可交互），展开 / 收起有高度过渡
 */
import {computed, inject, useId} from 'vue'
import {ChevronRight} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import {collapseKey, type CollapseName} from './collapse'

const {name} = defineProps<{
    name: CollapseName
}>()

defineSlots<{
    title?(): unknown
    default?(): unknown
}>()

const collapse = inject(collapseKey)!
const id = useId()

const open = computed(() => collapse.isOpen(name))
const simple = computed(() => collapse.simple.value)
</script>

<template>
    <div class="not-first:border-t not-first:border-separator">
        <!-- 标题里可能放按钮，不能用 button 套 -->
        <div
            role="button"
            tabindex="0"
            :aria-expanded="open"
            :aria-controls="id"
            class="flex min-h-11 cursor-pointer items-center gap-2 text-[14px] text-text select-none focus-visible:rounded-block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring touch:text-[16px]"
            :class="simple ? 'px-0 touch:active:opacity-60' : 'px-4 touch:active:bg-fill'"
            @click="collapse.toggle(name)"
            @keydown.enter.self.prevent="collapse.toggle(name)"
            @keydown.space.self.prevent="collapse.toggle(name)"
        >
            <DooIcon
                :icon="ChevronRight"
                class="text-[16px] text-text-3 transition-transform duration-200 motion-reduce:transition-none"
                :class="open && 'rotate-90'"
            />
            <slot name="title" />
        </div>
        <!-- 0fr ↔ 1fr 的行高过渡做高度动画，不用量内容高度 -->
        <div
            :id="id"
            class="grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none"
            :class="open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
            :inert="!open"
        >
            <div class="min-h-0 overflow-hidden">
                <div :class="simple ? 'pt-1 pb-4' : 'px-4 pt-1 pb-4'"><slot /></div>
            </div>
        </div>
    </div>
</template>
