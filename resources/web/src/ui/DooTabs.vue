<script setup lang="ts">
/**
 * 标签页：v-model 为当前标签的 name，里面放 DooTabPane（label 文字、count / count-type 数字徽标、disabled）
 * 标签栏放不下时横向滚动，切换时把当前标签滚进可见区；左右方向键在标签之间切换
 * 各面板都会渲染，非当前的隐藏，面板里的状态切换后保留
 * 根节点是纵向 flex：要让内容区铺满剩余高度时给 DooTabs 定高，内容区已是 flex-1
 *
 * <DooTabs v-model="tab"><DooTabPane name="all" :label="$L('全部')" :count="12">...</DooTabPane>...</DooTabs>
 */
import {nextTick, onMounted, provide, shallowReactive, useTemplateRef, watch} from 'vue'
import DooBadge from './DooBadge.vue'
import {tabsKey, type TabName, type TabPaneInfo} from './tabs'

const model = defineModel<TabName>()

defineSlots<{
    default?(): unknown
}>()

const nav = useTemplateRef<HTMLElement>('nav')
const panes = shallowReactive<TabPaneInfo[]>([])

provide(tabsKey, {
    active: model,
    register(pane) {
        panes.push(pane)
        // 面板可能由 v-for / v-if 动态插入，按 DOM 顺序重排标签
        panes.sort((a, b) => a.el.value && b.el.value && a.el.value.compareDocumentPosition(b.el.value) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1)
    },
    unregister(pane) {
        const index = panes.indexOf(pane)
        if (index > -1) {
            panes.splice(index, 1)
        }
    },
})

function select(pane: TabPaneInfo) {
    if (!pane.props.disabled) {
        model.value = pane.props.name
    }
}

function tabEl(name: TabName | undefined): HTMLElement | null | undefined {
    const pane = panes.find(item => item.props.name === name)
    return pane && nav.value?.querySelector<HTMLElement>(`#${CSS.escape(pane.id)}-tab`)
}

function onKeydown(event: KeyboardEvent) {
    const step = {ArrowLeft: -1, ArrowRight: 1}[event.key]
    if (!step) {
        return
    }
    const enabled = panes.filter(pane => !pane.props.disabled)
    const index = enabled.findIndex(pane => pane.props.name === model.value)
    const next = enabled[(index + step + enabled.length) % enabled.length]
    if (!next) {
        return
    }
    event.preventDefault()
    select(next)
    void nextTick(() => tabEl(next.props.name)?.focus())
}

function scrollToActive() {
    const tab = tabEl(model.value)
    if (!nav.value || !tab || nav.value.scrollWidth <= nav.value.clientWidth) {
        return
    }
    const {scrollLeft, clientWidth} = nav.value
    if (tab.offsetLeft < scrollLeft) {
        nav.value.scrollTo({left: tab.offsetLeft - 16, behavior: 'smooth'})
    } else if (tab.offsetLeft + tab.offsetWidth > scrollLeft + clientWidth) {
        nav.value.scrollTo({left: tab.offsetLeft + tab.offsetWidth - clientWidth + 16, behavior: 'smooth'})
    }
}

watch(model, () => nextTick(scrollToActive))
onMounted(() => nextTick(scrollToActive))
</script>

<template>
    <div class="flex min-h-0 flex-col">
        <!-- 标签栏是标签的定位父元素，滚动定位直接用 offsetLeft -->
        <div
            ref="nav"
            role="tablist"
            class="relative mb-4 flex shrink-0 gap-6 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-separator)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            @keydown="onKeydown"
        >
            <button
                v-for="pane in panes"
                :id="`${pane.id}-tab`"
                :key="pane.id"
                type="button"
                role="tab"
                :aria-selected="pane.props.name === model"
                :aria-controls="pane.id"
                :tabindex="pane.props.name === model ? 0 : -1"
                :disabled="pane.props.disabled"
                class="relative inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 px-0.5 text-[14px] whitespace-nowrap text-text-2 transition-colors duration-150 touch:text-[16px]"
                :class="[
                    'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-[1px] after:bg-primary after:transition-transform after:duration-200 motion-reduce:after:transition-none',
                    'disabled:cursor-not-allowed disabled:text-text-4',
                    'focus-visible:rounded-(--control-radius-sm) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring',
                    pane.props.name === model ? 'font-medium text-primary-text after:scale-x-100' : 'after:scale-x-0 enabled:hover:text-text',
                ]"
                @click="select(pane)"
            >
                <span>{{ pane.props.label }}</span>
                <DooBadge v-if="(pane.props.count ?? 0) > 0" :count="pane.props.count" :type="pane.props.countType ?? 'neutral'" size="small" />
            </button>
        </div>
        <div class="min-h-0 flex-1">
            <slot />
        </div>
    </div>
</template>
