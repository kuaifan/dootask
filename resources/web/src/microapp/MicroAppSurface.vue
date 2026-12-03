<script setup lang="ts">
/**
 * 应用窗口的内容：标题栏、胶囊、iframe、加载中和加载失败层；路由页、浮动窗口、铺满的窗口共用
 * - chrome default：主程序画标题栏（标题 + 胶囊）；immersive：应用自己画顶栏，胶囊叠在右上角（位置见 host.capsuleRect）
 * - 胶囊「···」：顶部是正在运行和最近打开的应用条（AppSwitcher，独立窗口里没有）；应用自己的菜单；打开方式（只有桌面端：整页 / 窗口，打勾的是当前的）；
 *   新标签页打开（Electron 为新窗口打开，也可 ⌘ / Ctrl + 点击入口）；独立窗口里回到主程序；重新加载；关闭应用（询问后关闭）
 * - 胶囊移动（换打开方式、应用 setCapsulePosition）220ms 减速过渡，系统开了减少动态效果时直接到位
 * - 胶囊「×」：离开，不问应用（移动网页转到后台；桌面端整页回到之前的页面、窗口隐藏，留在「已打开的应用」里）；独立窗口里询问后关闭
 * - 浮动窗口按住标题栏拖动（draggable 时发 drag）
 * - App 应用窗口里标题栏和胶囊由原生画，这里都不画
 */
import {useResizeObserver} from '@vueuse/core'
import {computed, h, onBeforeUnmount, ref, useTemplateRef} from 'vue'
import {$L} from '@/i18n'
import {isAppWindow} from '@/platform/app-window'
import {themeName} from '@/system/theme'
import DooButton from '@/ui/DooButton.vue'
import {joinMenuGroups, type DropdownEntry, type DropdownOption} from '@/ui/dropdown'
import DooSpin from '@/ui/DooSpin.vue'
import {useFreeFocus} from '@/ui/layer/free-focus'
import {openMenu} from '@/ui/menu'
import {useNarrow} from '@/ui/viewport'
import {backgroundColor} from './config'
import {
    CAPSULE_SIZE,
    capsuleLayout,
    capsuleRect,
    destroyMicroApp,
    leaveMicroApp,
    microAppState,
    placementOf,
    requestClose,
    retryApp,
    safeEdges,
    sendMenuClick,
    setCapsuleArea,
    type MicroAppInstance,
} from './host'
import {appMenuGroups, appMenuTiles, runAppMenu} from './app-menu'
import AppSwitcher from './AppSwitcher.vue'
import MicroAppFrame from './MicroAppFrame.vue'

const {app, draggable = false} = defineProps<{
    app: MicroAppInstance
    /** 浮动窗口可拖动：标题栏显示拖动光标，按下时发 drag */
    draggable?: boolean
}>()

const emit = defineEmits<{
    drag: [event: PointerEvent]
}>()

const root = useTemplateRef<HTMLElement>('root')
// 从弹窗里打开的应用盖在弹窗上，焦点要能进应用
useFreeFocus(root)

// 沉浸式时整个区域就是应用页面，量出来交给 host 把胶囊限制在里面（App 应用窗口里胶囊由原生画，按整个窗口算）
useResizeObserver(root, ([entry]) => {
    // 隐藏（离开、转到后台）时量出来是 0，不算
    if (!isAppWindow && entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setCapsuleArea(app.name, {width: entry.contentRect.width, height: entry.contentRect.height})
    }
})
onBeforeUnmount(() => setCapsuleArea(app.name, null))

const narrow = useNarrow()
const menuOpen = ref(false)
const immersive = computed(() => app.chrome === 'immersive')
const placement = computed(() => placementOf(app))
const edges = computed(() => safeEdges(app))
const loadError = computed(() => microAppState.loadErrors[app.name])
const renderFrame = computed(() => !!app.url && (app.isOpen || app.alive || microAppState.closings.includes(app.name)))

/** 应用设的底色：标题栏和内容区一起用，没设时透出主题底色 */
const backgroundStyle = computed(() => ({
    '--micro-body-background-color': backgroundColor(app.background, themeName.value === 'dark'),
}))

const layout = computed(() => capsuleLayout(app))
/** 标题文字右边给胶囊让位，再留 12 */
const titleBarStyle = computed(() => ({height: `${layout.value.titleBar}px`, paddingRight: `${layout.value.right + CAPSULE_SIZE.width + 12}px`}))

const capsuleStyle = computed(() => {
    if (!immersive.value) {
        const {top, right} = layout.value
        return {top: edges.value.top ? `calc(var(--safe-top) + ${top}px)` : `${top}px`, right: `${right}px`}
    }
    const rect = capsuleRect(app)
    return {top: `${rect.top}px`, right: `${rect.right}px`}
})

function close() {
    if (placement.value === 'full') {
        void requestClose(app.name)
    } else {
        void leaveMicroApp(app.name)
    }
}

function onMore(event: MouseEvent) {
    const custom: DropdownOption[] = app.capsuleMenus.map(item => ({label: item.label, command: `menu:${item.value}`}))
    const items: DropdownEntry[] = narrow.value ? appMenuTiles(app, custom) : joinMenuGroups([custom, ...appMenuGroups(app)])
    // 桌面端菜单右边和整个胶囊的右边对齐
    const button = event.currentTarget as Element
    openMenu({
        target: button.parentElement ?? button,
        placement: 'bottom-end',
        items,
        grid: narrow.value,
        gridTitle: app.title,
        header: microAppState.windowType === 'popout' ? undefined : () => h(AppSwitcher, {current: app.name}),
        onOpenChange: value => {
            menuOpen.value = value
        },
        onSelect: item => {
            const command = String(item.command)
            if (command.startsWith('menu:')) {
                sendMenuClick(app.name, command.slice(5))
            } else {
                runAppMenu(app, item)
            }
        },
    })
}
</script>

<template>
    <div ref="root" class="relative isolate flex size-full flex-col bg-canvas" :style="backgroundStyle">
        <!-- 菜单开着时盖住内容，点 iframe 也能关掉菜单 -->
        <div v-if="menuOpen" class="fixed inset-0 z-20" />
        <div
            v-if="!immersive && !isAppWindow"
            class="box-content flex shrink-0 touch-none items-center bg-(--micro-body-background-color) pl-4"
            :class="[edges.top && 'pt-(--safe-top)', draggable && 'cursor-move select-none']"
            :style="titleBarStyle"
            @pointerdown="draggable && emit('drag', $event)"
        >
            <div class="min-w-0 truncate text-sm font-medium text-text">{{ app.title }}</div>
        </div>
        <div
            v-if="!isAppWindow"
            class="absolute z-10 flex items-center rounded-2xl bg-[color-mix(in_srgb,var(--color-capsule)_60%,transparent)] transition-[background-color,top,right] duration-220 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-[background-color] hover:bg-[color-mix(in_srgb,var(--color-capsule)_90%,transparent)]"
            :style="capsuleStyle"
        >
            <button
                type="button"
                class="group/capsule flex h-[30px] w-[42px] cursor-pointer items-center justify-center"
                :aria-label="$L('更多')"
                @click="onMore"
            >
                <svg class="size-5 text-text transition-colors duration-200 group-hover/capsule:text-primary" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M2 11C3.10457 11 4 10.1046 4 9C4 7.89543 3.10457 7 2 7C0.895431 7 0 7.89543 0 9C0 10.1046 0.895431 11 2 11Z" fill="currentColor" />
                    <path d="M9 12C10.6569 12 12 10.6569 12 9C12 7.34315 10.6569 6 9 6C7.34315 6 6 7.34315 6 9C6 10.6569 7.34315 12 9 12Z" fill="currentColor" />
                    <path d="M16 11C17.1046 11 18 10.1046 18 9C18 7.89543 17.1046 7 16 7C14.8954 7 14 7.89543 14 9C14 10.1046 14.8954 11 16 11Z" fill="currentColor" />
                </svg>
            </button>
            <div class="h-4 w-px shrink-0 bg-border" />
            <button
                type="button"
                class="group/capsule flex h-[30px] w-[42px] cursor-pointer items-center justify-center"
                :aria-label="placement === 'full' ? $L('关闭') : $L('离开')"
                @click="close"
            >
                <svg class="size-5 text-text transition-colors duration-200 group-hover/capsule:text-primary" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M9 16C12.866 16 16 12.866 16 9C16 5.13401 12.866 2 9 2C5.13401 2 2 5.13401 2 9C2 12.866 5.13401 16 9 16Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="M9 12C10.6569 12 12 10.6569 12 9C12 7.34315 10.6569 6 9 6C7.34315 6 6 7.34315 6 9C6 10.6569 7.34315 12 9 12Z" fill="currentColor" />
                </svg>
            </button>
        </div>
        <div class="relative min-h-0 flex-1">
            <MicroAppFrame
                v-if="renderFrame"
                :key="`${app.url}-${microAppState.reloadNonce[app.name] ?? 0}`"
                :app="app"
            />

            <Transition enter-active-class="animate-fade-in" leave-active-class="animate-fade-out">
                <div
                    v-if="!isAppWindow && microAppState.loadings.includes(app.name)"
                    class="pointer-events-none absolute inset-0 z-8 flex items-center justify-center"
                    :class="!app.background && 'bg-canvas'"
                >
                    <DooSpin size="large" />
                </div>
            </Transition>

            <Transition enter-active-class="animate-fade-in" leave-active-class="animate-fade-out">
                <div v-if="loadError !== undefined" class="absolute inset-0 flex items-center justify-center bg-canvas p-6">
                    <div class="max-w-[360px] text-center">
                        <div class="text-base font-semibold text-text">{{ $L('应用加载失败') }}</div>
                        <div v-if="loadError > 0" class="mt-2 text-[13px] text-text-3">
                            {{ $L('服务器返回错误（HTTP (*)）', loadError) }}
                        </div>
                        <div class="mt-5 flex justify-center gap-3">
                            <DooButton type="primary" @click="retryApp(app.name)">{{ $L('重试') }}</DooButton>
                            <DooButton @click="destroyMicroApp(app.name)">{{ $L('关闭') }}</DooButton>
                        </div>
                    </div>
                </div>
            </Transition>
        </div>
    </div>
</template>
