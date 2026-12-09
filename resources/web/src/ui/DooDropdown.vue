<script setup lang="ts">
/**
 * 下拉菜单：菜单项用数据传（items），点中发 command(command, item) 后收起
 *
 * <DooDropdown :items="[{label: $L('编辑'), icon: Pencil, command: 'edit'}, {label: $L('删除'), danger: true, divided: true, command: 'delete'}]" @command="onCommand">
 *     <DooButton>{{$L('更多')}}</DooButton>
 * </DooDropdown>
 *
 * - 项的字段见 DropdownOption；{group: '标题'} 为分组标题；children 为子菜单
 * - #header 放在菜单项上方（窄屏在面板顶部，子菜单里不显示），如胶囊菜单的应用条
 * - 自定义项的内容用 #item="{item}"（右侧子菜单箭头与对勾仍由组件画；对某项不输出内容时该项按默认画）
 * - trigger：click（默认）/ hover / contextmenu（右键，在鼠标位置弹出）/ manual（只认 v-model:open 与 openAt）
 *   触屏上没有悬停，悬停触发改为点击开关
 * - size：菜单项行高 small 30（项多的菜单，一屏看得全）/ default 34 / large 38（与触发元素同宽的宽菜单），窄屏、触屏不变
 * - hide-on-select=false 时点中项后不收起（多选勾选类菜单）；width="reference" 时与触发元素同宽
 * - 不放触发元素（只用 openAt 弹出）时根元素隐藏，不占位置
 * - openAt(target) 在指定位置弹出：页面元素（滚出可见区域时隐藏），或 {x, y, width, height} 一块区域（右键位置、长按的列表项）；
 *   openAt(element, anchor) 上下弹出时贴 anchor 外框的边，左右仍对齐 element（如输入框里的按钮贴输入框上沿）
 * - 键盘：上下移动、右键展开子菜单、左键收起、回车选中、Esc 收起
 * - 窄屏改为底部操作面板（DooDropdownSheet），悬停触发也改为点击；触屏上右键触发改为长按
 * - 文字由调用方翻译好再传入
 */
import {computed, nextTick, provide, ref, shallowRef, toRef, useTemplateRef, watch, type VNode} from 'vue'
import {MenuAnchor, MenuContent, MenuPortal, MenuRoot} from 'reka-ui/internal'
import DooDropdownList from './DooDropdownList.vue'
import DooDropdownSheet from './DooDropdownSheet.vue'
import {dropdownKey, MENU_AUTO_WIDTH, MENU_CLASS, menuMaxHeight, type DropdownEntry, type DropdownOption} from './dropdown'
import {useLayer} from './layer/stack'
import {useDismissOnIframeFocus} from './iframe-dismiss'
import {createLongPress} from './long-press'
import {anchorReference, COLLISION_PADDING, freezableReference, hostZIndex, POINT_OFFSET, POPPER_OFFSET, pointReference, splitPlacement, type Placement, type PointTarget} from './popper'
import {useNarrow} from './viewport'

const HOVER_OPEN_DELAY = 100
// 悬停触发：移出后多久关（留时间移进菜单）
const HOVER_CLOSE_DELAY = 150

const {trigger = 'click', placement = 'bottom-start', hideOnSelect = true, ...props} = defineProps<{
    items: DropdownEntry[]
    trigger?: 'click' | 'hover' | 'contextmenu' | 'manual'
    placement?: Placement
    disabled?: boolean
    /** 触发元素独占一行（默认行内），如整行右键的列表项 */
    block?: boolean
    hideOnSelect?: boolean
    /** 数字为 px；'reference' 与触发元素同宽；不填按内容（子菜单始终按内容） */
    width?: number | 'reference'
    /** 最大高度（px），超出滚动 */
    maxHeight?: number
    /** 菜单项行高：small 30 / default 34 / large 38 */
    size?: 'small' | 'default' | 'large'
    /** 窄屏底部面板把菜单项排成宫格（见 DooDropdownSheet） */
    grid?: boolean
    /** 宫格上方的小标题 */
    gridTitle?: string
}>()

const emit = defineEmits<{
    command: [command: DropdownOption['command'], item: DropdownOption]
}>()

defineOptions({inheritAttrs: false})

const open = defineModel<boolean>('open', {default: false})

const slots = defineSlots<{
    default?(): unknown
    header?(): unknown
    item?(props: {item: DropdownOption}): unknown
}>()

const narrow = useNarrow()
const reference = useTemplateRef<InstanceType<typeof MenuAnchor>>('reference')
const pointAt = ref<PointTarget>()
const pointAnchor = shallowRef<Element>()
/** 关闭淡出期间冻结锚点矩形与菜单项，避免回调改动页面布局后触发浮层重定位闪跳 */
const frozenRect = shallowRef<DOMRect | null>(null)
const frozenItems = shallowRef<DropdownEntry[] | null>(null)
const zIndex = ref(0)
let pointerType = ''
let hoverTimer: ReturnType<typeof setTimeout> | undefined
const press = createLongPress(point => openAt(point))

const position = computed(() => splitPlacement(placement))
const pointBaseReference = computed(() => {
    const target = pointAt.value
    if (target instanceof Element && pointAnchor.value) {
        return anchorReference(target, pointAnchor.value, position.value.side)
    }
    return target ? pointReference(target) : undefined
})
const pointContentReference = computed(() => (
    pointBaseReference.value ? freezableReference(pointBaseReference.value, () => frozenRect.value) : undefined
))
const contentReference = computed(() => {
    if (pointContentReference.value) {
        return pointContentReference.value
    }
    const frozen = frozenRect.value
    return frozen ? {getBoundingClientRect: () => frozen} : undefined
})

function freezeForClose() {
    if (!frozenRect.value) {
        const el = pointBaseReference.value ?? (reference.value?.$el as Element | undefined)
        const rect = el?.getBoundingClientRect()
        if (rect && (rect.width || rect.height || rect.top || rect.left)) {
            frozenRect.value = new DOMRect(rect.x, rect.y, rect.width, rect.height)
        }
    }
    if (!frozenItems.value) {
        frozenItems.value = props.items
    }
}
// 在一个点（鼠标位置）弹出时贴得更近
const sideOffset = computed(() => {
    const target = pointAt.value
    return target && !(target instanceof Element) && !target.height ? POINT_OFFSET : POPPER_OFFSET
})
const contentStyle = computed(() => ({
    zIndex: zIndex.value,
    width: props.width === 'reference' ? 'var(--reka-popper-anchor-width)' : props.width && `${props.width}px`,
    maxHeight: menuMaxHeight(props.maxHeight),
}))

const {zIndex: layerZIndex} = useLayer(open, {onBack: hide})
watch(open, value => {
    if (value) {
        zIndex.value = Math.max(layerZIndex.value, hostZIndex(reference.value?.$el as HTMLElement | undefined) + 1)
    }
}, {immediate: true})

watch(open, value => {
    if (value) {
        frozenRect.value = null
        frozenItems.value = null
    } else {
        freezeForClose()
    }
}, {flush: 'sync'})

function show() {
    clearTimeout(hoverTimer)
    if (props.disabled || props.items.length === 0) {
        return
    }
    open.value = true
}

function hide() {
    clearTimeout(hoverTimer)
    open.value = false
}

function openAt(target: PointTarget, anchor?: Element) {
    pointAt.value = target
    pointAnchor.value = anchor
    // 调用方常常先改数据（如记下长按的是哪一项）再弹出，等它把新的 items 传进来再判断，否则拿到的是上一次的（第一次是空的，弹不出来）
    void nextTick(show)
}

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    if (trigger === 'contextmenu' && !props.disabled) {
        press.down(event)
    }
}

function onClick() {
    if (trigger === 'click' || (trigger === 'hover' && (narrow.value || (pointerType && pointerType !== 'mouse')))) {
        pointAt.value = undefined
        pointAnchor.value = undefined
        if (open.value) {
            hide()
        } else {
            show()
        }
    }
}

function onContextMenu(event: MouseEvent) {
    if (trigger !== 'contextmenu' || props.disabled) {
        return
    }
    event.preventDefault()
    // 触屏的长按交给 onPointerDown 计时（iOS 不发 contextmenu，安卓发的这次忽略）
    if (pointerType === 'touch') {
        return
    }
    openAt({x: event.clientX, y: event.clientY})
}

function onPointerEnter(event: PointerEvent) {
    if (trigger !== 'hover' || event.pointerType !== 'mouse' || narrow.value) {
        return
    }
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(() => {
        pointAt.value = undefined
        pointAnchor.value = undefined
        show()
    }, HOVER_OPEN_DELAY)
}

function onPointerLeave(event: PointerEvent) {
    if (trigger !== 'hover' || event.pointerType === 'touch' || narrow.value) {
        return
    }
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(hide, HOVER_CLOSE_DELAY)
}

function onContentPointerEnter() {
    if (trigger === 'hover') {
        clearTimeout(hoverTimer)
    }
}

// 点在触发元素上交给它自己的点击开关，不当作点外面
let closedOutside = false
function onInteractOutside(event: Event) {
    const target = event.target as Node | null
    if (target && (reference.value?.$el as HTMLElement | undefined)?.contains(target)) {
        event.preventDefault()
        return
    }
    closedOutside = true
}
useDismissOnIframeFocus(open, () => {
    closedOutside = true
    hide()
})

// 右键按下就弹菜单（Linux、macOS），滑入动画会让菜单短暂盖住指针，松开右键时菜单项会把这次松开当成选中，直接执行第一项
function onContentPointerUp(event: PointerEvent) {
    if (event.button === 2) {
        event.stopPropagation()
    }
}

// 收起动画期间菜单还在页面上：选中项接着弹出的浮层（日历、另一个菜单）盖住指针时，菜单项收到移出 / 移动会把焦点抢回菜单，
// 新浮层当作焦点移出而关掉。收起中在捕获阶段截住，不让事件到菜单项（pointerleave 不可取消，只能截住）
function onContentPointerIdle(event: PointerEvent) {
    if (!open.value) {
        event.stopPropagation()
    }
}

// 点外面关掉的、悬停弹出的、只用 openAt 弹出的（没有真正的触发元素）不还焦点：这时可能已经打开了另一个浮层
// （另一个菜单、选中项接着弹出的日历），焦点被抢回来，新浮层会当作焦点移出而跟着关掉
function onCloseAutoFocus(event: Event) {
    if (closedOutside || trigger === 'hover' || trigger === 'manual') {
        event.preventDefault()
    }
    closedOutside = false
}

provide(dropdownKey, {
    zIndex,
    narrow,
    maxHeight: toRef(props, 'maxHeight'),
    size: toRef(() => props.size ?? 'default'),
    renderItem: item => slots.item?.({item}) as VNode[] | undefined,
    select(item, event) {
        if (hideOnSelect) {
            clearTimeout(hoverTimer)
            // 先于父级 @command 回调冻结定位，避免回调改动 DOM 把锚点顶移导致关闭动画瞬间跳位
            freezeForClose()
        } else {
            event.preventDefault()
        }
        emit('command', item.command, item)
    },
    enter: onContentPointerEnter,
    leave: onPointerLeave,
})

function onSheetSelect(item: DropdownOption) {
    emit('command', item.command, item)
    if (hideOnSelect) {
        hide()
    }
}

defineExpose({
    open: show,
    close: hide,
    openAt,
})
</script>

<template>
    <MenuRoot :open="open && !narrow" :modal="false" @update:open="value => value ? show() : hide()">
        <MenuAnchor
            ref="reference"
            v-bind="$attrs"
            :class="[block ? 'block' : 'inline-block', trigger === 'contextmenu' && 'touch:select-none touch:[-webkit-touch-callout:none]']"
            :hidden="!$slots.default"
            @pointerdown="onPointerDown"
            @pointermove="press.cancel"
            @pointerup="press.cancel"
            @pointercancel="press.cancel"
            @click="onClick"
            @contextmenu="onContextMenu"
            @pointerenter="onPointerEnter"
            @pointerleave="onPointerLeave"
        >
            <slot />
        </MenuAnchor>
        <MenuPortal>
            <MenuContent
                :class="[MENU_CLASS, !width && MENU_AUTO_WIDTH]"
                :style="contentStyle"
                :reference="contentReference"
                :side="position.side"
                :align="position.align"
                :side-offset="sideOffset"
                :collision-padding="COLLISION_PADDING"
                hide-when-detached
                @interact-outside="onInteractOutside"
                @close-auto-focus="onCloseAutoFocus"
                @pointerenter="onContentPointerEnter"
                @pointerleave="onPointerLeave"
                @pointerup.capture="onContentPointerUp"
                @pointermove.capture="onContentPointerIdle"
                @pointerleave.capture="onContentPointerIdle"
            >
                <slot name="header" />
                <DooDropdownList :items="frozenItems ?? items" />
            </MenuContent>
        </MenuPortal>
    </MenuRoot>
    <DooDropdownSheet v-if="narrow" :open="open" :items="items" :grid="grid" :grid-title="gridTitle" @update:open="value => value || hide()" @select="onSheetSelect">
        <template v-if="$slots.header" #header>
            <slot name="header" />
        </template>
    </DooDropdownSheet>
</template>
