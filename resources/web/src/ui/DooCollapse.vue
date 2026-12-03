<script setup lang="ts">
/**
 * 折叠面板：里面放 DooCollapseItem；默认带外框、各项之间分隔线，simple 去掉外框只留分隔线
 * accordion 时 v-model 为单个 name（同时只展开一项，再点收起为 ''），否则为 name 数组
 *
 * <DooCollapse v-model="open" accordion><DooCollapseItem name="base"><template #title>{{ $L('基本信息') }}</template>...</DooCollapseItem></DooCollapse>
 */
import {provide, toRef} from 'vue'
import {collapseKey, isCollapseOpen, toggleCollapse, type CollapseName, type CollapseValue} from './collapse'

const {accordion = false, simple = false} = defineProps<{
    accordion?: boolean
    simple?: boolean
}>()

const model = defineModel<CollapseValue>({default: ''})

defineSlots<{
    default?(): unknown
}>()

provide(collapseKey, {
    simple: toRef(() => simple),
    isOpen: (name: CollapseName) => isCollapseOpen(model.value, name, accordion),
    toggle: (name: CollapseName) => {
        model.value = toggleCollapse(model.value, name, accordion)
    },
})
</script>

<template>
    <div :class="!simple && 'rounded-block border border-separator bg-surface'">
        <slot />
    </div>
</template>
