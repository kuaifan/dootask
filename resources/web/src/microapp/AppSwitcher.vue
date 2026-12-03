<script setup lang="ts">
/**
 * 胶囊「···」顶部的应用条（列表规则见 switcher.ts）：上面一行「最近应用」小字，下面图标一行横向滚动，不显示滚动条，还能往哪边滚哪边渐隐
 * - 桌面端：26px 图标，悬停提示名称；鼠标滚轮上下滚也横着走；宽度跟菜单走，不撑宽菜单
 * - 窄屏（底部面板）：50px 图标，每格 71 宽，下面写名称（同面板宫格），手指横划
 * - 绿点 = 正在运行，点了原样切回；其他重新打开（桌面端 ⌘ / Ctrl + 点击在独立窗口打开）
 * - 从浮动窗口切到整页打开的应用时，当前窗口离开（隐藏），不挡在前面
 */
import {computed, onMounted, ref, useTemplateRef} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {$L} from '@/i18n'
import {closeMenu} from '@/ui/menu'
import {useNarrow} from '@/ui/viewport'
import {findApp, leaveMicroApp, openedApps, openMicroApp, placementOf, showOpenedApp} from './host'
import {preferredPresentation} from './preferences'
import {useMicroAppStore} from './store'
import {switcherApps, type SwitcherApp} from './switcher'

const {current} = defineProps<{
    /** 当前应用（name），不列出 */
    current: string
}>()

/** 渐隐宽度（遮罩只看透明度，颜色随便用 currentColor） */
const FADE = 32

const narrow = useNarrow()
const store = useMicroAppStore()
const scroller = useTemplateRef<HTMLElement>('scroller')
const fadeLeft = ref(false)
const fadeRight = ref(false)

const apps = computed(() => switcherApps(openedApps(), current))

const maskStyle = computed(() => {
    if (!fadeLeft.value && !fadeRight.value) {
        return undefined
    }
    const mask = `linear-gradient(to right, transparent 0, currentColor ${fadeLeft.value ? FADE : 0}px, currentColor calc(100% - ${fadeRight.value ? FADE : 0}px), transparent 100%)`
    return {maskImage: mask, WebkitMaskImage: mask}
})

function updateFade() {
    const el = scroller.value
    if (!el) {
        return
    }
    const max = el.scrollWidth - el.clientWidth
    fadeLeft.value = el.scrollLeft > 1
    fadeRight.value = el.scrollLeft < max - 1
}

onMounted(updateFade)
useResizeObserver(scroller, updateFade)

/** 鼠标滚轮上下滚转成横向（触控板左右划照常） */
function onWheel(event: WheelEvent) {
    const el = scroller.value
    if (!el || el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        return
    }
    event.preventDefault()
    el.scrollLeft += event.deltaY
}

/** 目标会在整页打开（只有桌面端会问：从浮动窗口切过去时） */
function opensAsPage(app: SwitcherApp): boolean {
    const instance = findApp(app.name)
    if (app.running && instance) {
        return placementOf(instance) === 'page'
    }
    const menu = store.menus.find(item => item.name === app.name)
    return !!menu && placementOf({presentation: preferredPresentation(menu, false)}) === 'page'
}

function launch(app: SwitcherApp, event: MouseEvent) {
    closeMenu()
    const newWindow = !app.running && (event.metaKey || event.ctrlKey)
    const from = findApp(current)
    if (!newWindow && from && placementOf(from) === 'window' && opensAsPage(app)) {
        void leaveMicroApp(current)
    }
    if (app.running) {
        showOpenedApp(app.name)
    } else {
        void openMicroApp({id: app.id, key: app.key, newWindow})
    }
}
</script>

<template>
    <template v-if="apps.length > 0">
        <div class="text-[12px] leading-4 text-text-3" :class="narrow ? 'px-4.5 pt-1.5' : 'px-2.5 pt-1.5'">{{ $L('最近应用') }}</div>
        <div
            ref="scroller"
            class="flex w-0 min-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            :class="narrow ? 'px-[7.5px] pt-3 pb-4' : 'gap-2.5 px-2.5 pt-3 pb-2'"
            :style="maskStyle"
            @scroll="updateFade"
            @wheel="onWheel"
        >
            <button
                v-for="app in apps"
                :key="app.name"
                v-tooltip="narrow ? undefined : app.title"
                type="button"
                class="group/app flex shrink-0 cursor-pointer flex-col items-center"
                :class="narrow ? 'w-[71px] gap-2 active:opacity-60' : ''"
                :aria-label="app.title"
                @click="launch(app, $event)"
            >
                <span
                    class="relative bg-contain bg-center bg-no-repeat transition-transform duration-150"
                    :class="narrow ? 'size-12.5' : 'size-6.5 group-hover/app:scale-110'"
                    :style="app.icon ? {backgroundImage: `url(${app.icon})`} : undefined"
                >
                    <span
                        v-if="app.running"
                        class="absolute -right-0.5 -bottom-0.5 rounded-full bg-success ring-2"
                        :class="narrow ? 'size-2 ring-surface' : 'size-1.5 ring-surface-overlay'"
                    />
                </span>
                <span v-if="narrow" class="max-w-full truncate px-0.5 text-[13px] leading-4 text-text-2">{{ app.title }}</span>
            </button>
        </div>
        <div class="h-px bg-separator" :class="narrow ? 'mx-4.5' : 'mx-1.5 my-1'" />
    </template>
</template>
