<script setup lang="ts">
/**
 * 提及列表：贴着光标弹出（默认在上方，放不下翻到下方），光标位置变了（输入框被挤动）跟着走；分组标题吸顶
 * - ↑ ↓ 选择（循环），回车 / Tab 选中，Esc 关闭（由 onKeyDown 接管编辑器按键）
 * - 成员显示头像和在线状态，机器人带图标；「所有人」显示 @ 圆标；右侧灰字显示提示（已完成、斜杠菜单的字符）
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {autoUpdate, computePosition, flip, offset, shift} from '@floating-ui/dom'
import {Bot} from 'lucide-vue-next'
import {useLayer} from '@/ui/layer/stack'
import {COLLISION_PADDING} from '@/ui/popper'
import UserAvatar from '@/user/UserAvatar.vue'
import {$L} from '@/i18n'
import type {MentionGroup, MentionItem} from './mention-source'

const props = defineProps<{
    /** 触发字符当前的位置 */
    rect: () => DOMRect | null
    groups: MentionGroup[]
    loading: boolean
}>()

const emit = defineEmits<{
    select: [item: MentionItem]
    close: []
}>()

const root = useTemplateRef<HTMLElement>('root')
const active = ref(0)
const style = ref<Record<string, string>>({left: '0', top: '0', visibility: 'hidden'})

const {zIndex} = useLayer(ref(true), {onBack: () => emit('close')})

const items = computed(() => props.groups.flatMap(group => group.items))
const compact = computed(() => items.value.every(item => !item.userid && !item.all))

let lastRect = new DOMRect()
const anchor = {
    getBoundingClientRect: () => {
        lastRect = props.rect() ?? lastRect
        return lastRect
    },
}

watch(() => props.groups, () => {
    active.value = 0
    void place()
})

// 列表出现后一直跟着光标（每帧比对位置，变了才重算）
watch(root, (el, _, onCleanup) => {
    if (el) {
        onCleanup(autoUpdate(anchor, el, () => void place(), {animationFrame: true}))
    }
})

async function place() {
    await nextTick()
    if (!root.value) {
        return
    }
    const {x, y} = await computePosition(anchor, root.value, {
        strategy: 'fixed',
        placement: 'top-start',
        middleware: [offset(6), flip({padding: COLLISION_PADDING}), shift({padding: COLLISION_PADDING})],
    })
    style.value = {left: `${x}px`, top: `${y}px`}
}

function scrollToActive() {
    void nextTick(() => root.value?.querySelector('[data-active]')?.scrollIntoView({block: 'nearest'}))
}

function onKeyDown(event: KeyboardEvent): boolean {
    const count = items.value.length
    switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
            if (count > 0) {
                active.value = (active.value + (event.key === 'ArrowUp' ? count - 1 : 1)) % count
                scrollToActive()
            }
            return true
        case 'Enter':
        case 'Tab': {
            const item = items.value[active.value]
            if (item) {
                emit('select', item)
                return true
            }
            return false
        }
        case 'Escape':
            emit('close')
            return true
    }
    return false
}

defineExpose({onKeyDown})
</script>

<template>
    <Teleport to="body">
        <!-- pointer-events-auto：弹窗打开时 body 不接收指针事件，挂在 body 上的列表要自己打开，否则滚不动、点不中 -->
        <div
            v-if="items.length > 0 || loading"
            ref="root"
            class="pointer-events-auto fixed max-h-90 max-w-70 min-w-55 overflow-x-hidden overflow-y-auto rounded-lg bg-surface-overlay pb-2 text-text shadow-md"
            :style="{...style, zIndex}"
            @mousedown.prevent
        >
            <!-- 顶部留白不用内边距：内边距里吸顶标题会和上沿隔一截 -->
            <div v-if="!groups[0]?.title" class="h-2" />
            <template v-for="(group, groupIndex) in groups" :key="groupIndex">
                <div
                    v-if="group.title"
                    class="sticky top-0 z-10 truncate bg-surface-overlay px-5 text-[12px] leading-10 text-text-4"
                >
                    {{ group.title }}
                </div>
                <div
                    v-for="item in group.items"
                    :key="`${item.id}-${item.label}`"
                    class="mx-2 flex cursor-pointer items-center rounded px-2"
                    :class="[compact ? 'h-10 px-3' : 'h-11', items[active] === item && 'bg-fill']"
                    :data-active="items[active] === item ? '' : undefined"
                    @mouseenter="active = items.indexOf(item)"
                    @click="emit('select', item)"
                >
                    <span v-if="item.all" class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-on-accent">@</span>
                    <UserAvatar v-else-if="item.userid" :userid="item.userid" :size="28" />
                    <Bot v-if="item.bot" class="-mr-1 ml-2 size-4 shrink-0 text-primary" />
                    <span class="min-w-0 flex-1 truncate px-2 text-[14px]" :title="item.label">{{ item.label }}</span>
                    <span v-if="item.tip" class="max-w-1/2 shrink-0 truncate pr-2 text-[12px] text-text-3">{{ item.tip }}</span>
                </div>
            </template>
            <div v-if="loading" class="px-5 text-[12px] leading-10 text-text-3">{{ $L('加载中...') }}</div>
        </div>
    </Teleport>
</template>
