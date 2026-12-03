<script setup lang="ts">
/**
 * DooTabs 的面板：name 与 DooTabs 的 v-model 对应，label 为标签文字
 * count 大于 0 时文字后显示数字徽标，count-type 为徽标颜色（同 DooBadge 的 type，默认 neutral 灰色计数，未读用 danger）
 */
import {computed, inject, onBeforeUnmount, onMounted, useId, useTemplateRef} from 'vue'
import type {BadgeType} from './badge'
import {tabsKey, type TabName, type TabPaneInfo} from './tabs'

const props = defineProps<{
    name: TabName
    label?: string
    count?: number
    countType?: BadgeType
    disabled?: boolean
}>()

defineSlots<{
    default?(): unknown
}>()

const tabs = inject(tabsKey)!
const pane: TabPaneInfo = {id: useId(), el: useTemplateRef<HTMLElement>('el'), props}

const active = computed(() => tabs.active.value === props.name)

onMounted(() => tabs.register(pane))
onBeforeUnmount(() => tabs.unregister(pane))
</script>

<template>
    <div v-show="active" :id="pane.id" ref="el" role="tabpanel" :aria-labelledby="`${pane.id}-tab`">
        <slot />
    </div>
</template>
