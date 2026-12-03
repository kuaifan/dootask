<script setup lang="ts">
/**
 * Tab 首页的大标题：随内容滚动，滚出后顶部出现小标题条；放在页面滚动容器里
 * - compactDivider：小标题条底部分割线，默认显示
 * - compactTarget：决定小标题条出现时机的元素，被小标题条完全盖住时出现（默认大标题行滑出顶部时出现）
 *
 * <LargeHeader :title="$L('消息')"><template #right>...</template><SearchBar /></LargeHeader>
 */
import {useTemplateRef} from 'vue'
import CompactBar from './CompactBar.vue'

const {title, compactTitle = '', compactTarget, compactDivider = true} = defineProps<{
    title: string
    /** 小标题条的文字，默认同 title */
    compactTitle?: string
    compactTarget?: () => Element | null | undefined
    /** 小标题条底部分割线，默认显示 */
    compactDivider?: boolean
}>()

defineSlots<{
    default?: () => unknown
    right?: () => unknown
}>()

const row = useTemplateRef<HTMLElement>('row')
const compact = useTemplateRef<InstanceType<typeof CompactBar>>('compact')

defineExpose({
    /** 滚动位置被直接改写后立即同步小标题条 */
    syncCompact: () => compact.value?.sync(),
})
</script>

<template>
    <div class="shrink-0 pt-(--safe-top)">
        <CompactBar
            ref="compact"
            :title="compactTitle || title"
            :target="compactTarget ?? (() => row)"
            :cover-target="!!compactTarget"
            :divider="compactDivider"
        />
        <div ref="row" class="flex min-h-11 items-center gap-2 px-4 pt-3">
            <h1 class="min-w-0 flex-1 truncate text-[24px] leading-8 font-semibold text-text">{{ title }}</h1>
            <div v-if="$slots.right" class="flex shrink-0 items-center gap-2">
                <slot name="right" />
            </div>
        </div>
        <slot />
    </div>
</template>
