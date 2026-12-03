<script setup lang="ts">
/**
 * 路由页 /manage/apps/:id/:key 的路由组件；显示哪个应用由 MicroAppHost → host.syncRoute 按地址决定
 * - 网页端只占位，内容在 MicroAppPages（叠在页面区上）
 * - 移动网页：内容就在这一层页面里，跟着页面栈推入、返回；转到后台时这一层停放在页面栈里（MobileShell 的 park），
 *   真正出栈卸载时销毁应用。同一应用换了地址时只有最新的那一层渲染（ownsPage）
 * - 应用登记了 onNativeBack 时禁止页面栈侧滑，左边缘右滑改为松手时拉够着才发 native_back 给应用（滑回去、被系统取消的不发），
 *   应用要的话（indicator）画返回指示器：按下时定在手指高度（限制在可见区域里，避开输入法），之后不跟手；
 *   越拉越宽，箭头的透明度和大小随鼓包鼓出的比例变化，鼓满后再拉像橡皮筋只宽一点点；松手后收回；
 *   页面栈自己做侧滑返回时左边缘也盖一条窄的透明条接住触摸（iframe 里的触摸到不了页面栈）
 * - iOS 浏览器自带侧滑返回，不盖透明条也不画指示器：系统侧滑就是浏览器后退，登记了 onNativeBack 时由 guardMobileBack 发 native_back
 */
import {computed, onBeforeUnmount, onScopeDispose, ref} from 'vue'
import {useRoute} from 'vue-router'
import {windowState} from '@/app/window-state'
import {blockSwipeBack} from '@/shell/back'
import {hasNativeSwipeBack} from '@/shell/mobile/swipe-back'
import {menuName} from './menus'
import {closeMicroApp, emitNativeBack, microAppState, nativeBackIndicator, nativeBackRegistered, ownsPage, placementOf} from './host'
import MicroAppSurface from './MicroAppSurface.vue'

/**
 * 拉够（同 App 的 EdgeSwipe、Android 返回手势），松手时拉够着才算一次返回：
 * 右滑超过 BACK_TRIGGER 且以水平为主时拉够；拉够后从最远处往回滑 BACK_TOGGLE（或改成竖着滑）取消，
 * 取消后从最近处再往右 BACK_TOGGLE 重新拉够；没拉够过时竖着滑超过 BACK_TOGGLE 放过
 */
const BACK_TRIGGER = 16
const BACK_TOGGLE = 32
/**
 * 返回指示器跟手鼓多宽（右滑距离的一半），和模板里 w-10 一致；高度的一半（h-40）；
 * 鼓满后再拉像橡皮筋：最多再宽 INDICATOR_STRETCH，再拉 INDICATOR_SOFT 时宽出一半
 */
const INDICATOR_WIDTH = 40
const INDICATOR_STRETCH = 16
const INDICATOR_SOFT = 100
const INDICATOR_HALF = 80

const nativeSwipe = hasNativeSwipeBack(navigator.userAgent, navigator.maxTouchPoints, matchMedia('(display-mode: standalone)').matches)
const route = useRoute()
const name = menuName(String(route.params['id']), String(route.params['key']))
const fullPath = route.fullPath
const app = computed(() => microAppState.apps.find(item => item.name === name && (item.isOpen || item.alive) && placementOf(item) === 'page'))
const owner = computed(() => ownsPage(name, fullPath) && !!app.value)
const nativeBack = computed(() => owner.value && nativeBackRegistered(name))

onScopeDispose(blockSwipeBack(() => nativeBack.value && app.value?.isOpen === true))

let swipe: {x: number, y: number, id: number, everArmed: boolean, anchor: number} | null = null
/** 返回指示器：右滑距离、高度（相对这一层，按下时定好）、拉够了；released 时收回 */
const pull = ref({dx: 0, y: 0, armed: false, released: true})
const indicatorShown = computed(() => nativeBack.value && nativeBackIndicator(name))
const pullWidth = computed(() => {
    const over = Math.max(0, pull.value.dx - INDICATOR_WIDTH * 2)
    return Math.min(INDICATOR_WIDTH, pull.value.dx / 2) + INDICATOR_STRETCH * over / (over + INDICATOR_SOFT)
})

/** 箭头的透明度和大小跟鼓包鼓出的比例走 */
const arrowRatio = computed(() => Math.min(1, pullWidth.value / INDICATOR_WIDTH))

function onEdgeDown(event: PointerEvent) {
    // 限制在这一层和可见区域（弹出输入法时变小）的交集里
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const viewport = window.visualViewport
    const top = Math.max(rect.top, viewport ? viewport.offsetTop : 0) + INDICATOR_HALF
    const bottom = Math.min(rect.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - INDICATOR_HALF
    swipe = {x: event.clientX, y: event.clientY, id: event.pointerId, everArmed: false, anchor: 0}
    pull.value = {dx: 0, y: Math.max(top, Math.min(event.clientY, bottom)) - rect.top, armed: false, released: false}
}

function onEdgeMove(event: PointerEvent) {
    if (!swipe || swipe.id !== event.pointerId || !nativeBack.value) {
        return
    }
    const dx = Math.max(0, event.clientX - swipe.x)
    const dy = Math.abs(event.clientY - swipe.y)
    if (!swipe.everArmed && dy > BACK_TOGGLE && dy * 2 > dx) {
        endSwipe()
        return
    }
    const horizontal = dx * 2 >= dy
    let armed = pull.value.armed
    if (armed) {
        swipe.anchor = Math.max(swipe.anchor, dx)
        armed = horizontal && swipe.anchor - dx < BACK_TOGGLE
    } else {
        swipe.anchor = swipe.everArmed ? Math.min(swipe.anchor, dx) : dx
        armed = horizontal && dx > BACK_TRIGGER && (!swipe.everArmed || dx - swipe.anchor >= BACK_TOGGLE)
    }
    if (armed !== pull.value.armed) {
        swipe.anchor = dx
        swipe.everArmed ||= armed
    }
    pull.value = {...pull.value, dx, armed}
}

function onEdgeUp(event: PointerEvent) {
    if (swipe?.id !== event.pointerId) {
        return
    }
    const fire = pull.value.armed && nativeBack.value
    endSwipe()
    if (fire) {
        emitNativeBack(name, 'back')
    }
}

function onEdgeCancel(event: PointerEvent) {
    if (swipe?.id === event.pointerId) {
        endSwipe()
    }
}

function endSwipe() {
    swipe = null
    pull.value = {...pull.value, dx: 0, armed: false, released: true}
}

onBeforeUnmount(() => {
    const current = microAppState.apps.find(item => item.name === name)
    if (windowState.portrait && current && ownsPage(name, fullPath) && !current.parked && !current.isOpen) {
        closeMicroApp(name, true)
    }
})
</script>

<template>
    <div>
        <template v-if="windowState.portrait && app && owner">
            <MicroAppSurface :app="app" />
            <div
                v-if="!nativeSwipe"
                class="absolute inset-y-0 left-0 z-20 w-3 touch-none"
                @pointerdown="onEdgeDown"
                @pointermove="onEdgeMove"
                @pointerup="onEdgeUp"
                @pointercancel="onEdgeCancel"
            />
            <div
                v-if="!nativeSwipe && indicatorShown"
                class="pointer-events-none absolute left-0 z-20 h-40 w-10 -translate-y-1/2"
                :style="{top: `${pull.y}px`}"
            >
                <svg
                    class="absolute inset-0 size-full origin-left text-text/85"
                    :class="pull.released && 'transition-transform duration-200 ease-out'"
                    :style="{transform: `scaleX(${pullWidth / INDICATOR_WIDTH})`}"
                    viewBox="0 0 40 160"
                    preserveAspectRatio="none"
                >
                    <path d="M0 0C0 48 40 48 40 80C40 112 0 112 0 160Z" fill="currentColor" />
                </svg>
                <svg
                    class="absolute top-1/2 left-0 size-3 -mt-1.5 -ml-1.5 text-canvas"
                    :class="pull.released && 'transition-all duration-200 ease-out'"
                    :style="{translate: `${pullWidth * 0.45}px 0`, scale: 0.6 + 0.6 * arrowRatio, opacity: arrowRatio}"
                    viewBox="0 0 12 12"
                    fill="none"
                >
                    <path d="M7.5 2 3.5 6l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
            </div>
        </template>
    </div>
</template>
