/**
 * 浮层栈：弹窗、对话框、气泡、菜单共用一套层级
 * - 每打开一层取一个递增的 z-index，后打开的永远在上面，不用各处写死层级
 * - 带遮罩的层共用一个遮罩（LayerHost 渲染），放在最上面那个带遮罩的层下面，叠开多个弹窗时遮罩不会越叠越深
 * - closeTopLayer 给返回手势用：安卓返回键、侧滑返回、Electron 关闭窗口快捷键先关最上面的浮层，没有浮层才返回上一页
 */
import {computed, onScopeDispose, ref, shallowReactive, shallowRef, watch, type Ref} from 'vue'

export interface LayerOptions {
    /** 显示遮罩，默认 false */
    mask?: boolean
    /** 返回手势（安卓返回键、侧滑返回、Cmd+W）落在这一层时调用；不传则这一层挡住返回但不关闭 */
    onBack?: () => void
    /** 入栈 / 置顶时保留当前聚焦的 iframe（仅微应用窗口自身激活时传 true；其余主程序浮层盖在 iframe 上方时默认释放 iframe 焦点，避免 Esc 等键盘事件落进底层 iframe） */
    retainIframeFocus?: boolean
}

interface Layer {
    id: number
    zIndex: number
    mask: boolean
    onBack?: () => void
}

const BASE_Z_INDEX = 1000

const layers = shallowReactive<Layer[]>([])
let seed = 0
let topZIndex = BASE_Z_INDEX

/** 最上面那个带遮罩的层，没有则为 undefined */
export const maskLayer = computed(() => layers.findLast(layer => layer.mask))

/** 当前是否有带遮罩的层（打开时页面不能滚动） */
export const masked = computed(() => !!maskLayer.value)

/** 共用遮罩的元素（LayerHost 挂上），跟手拖动时直接改它的不透明度，不走渲染 */
export const maskElement = shallowRef<HTMLElement | null>(null)

/** 遮罩恢复不透明时的过渡 */
export const MASK_RESTORE = 'opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1)'

const pushListeners = new Set<() => void>()

function push(options: LayerOptions): Layer {
    // 主程序浮层盖到 iframe 上方时，释放底层 iframe 焦点，避免 Esc / 方向键等键盘事件被底层微应用截走
    if (!options.retainIframeFocus && typeof document !== 'undefined' && document.activeElement instanceof HTMLIFrameElement) {
        document.activeElement.blur()
    }
    const layer: Layer = {id: ++seed, zIndex: ++topZIndex, mask: !!options.mask, onBack: options.onBack}
    layers.push(layer)
    pushListeners.forEach(listener => listener())
    return layer
}

/** 有新的层入栈（含置顶）或层级归零（全部出栈）时回调，返回取消函数；给要盖在别的层上面的窗口用（如 AI 浮窗） */
export function onLayerPush(listener: () => void): () => void {
    pushListeners.add(listener)
    return () => pushListeners.delete(listener)
}

function remove(layer: Layer) {
    const index = layers.indexOf(layer)
    if (index > -1) {
        layers.splice(index, 1)
    }
    if (layers.length === 0) {
        // 层级从头算，跟随层级的元素（AI 浮动按钮、会议悬浮球）一起回落，否则先回落的会被没回落的盖住
        topZIndex = BASE_Z_INDEX
        pushListeners.forEach(listener => listener())
    }
}

/** 盖在所有浮层之上的 z-index（不入栈），给不参与返回手势的临时元素用，如文字提示 */
export function aboveLayers(): number {
    return topZIndex + 1
}

/** 占用一个新的 z-index（不入栈），给自己管理层级的外部内容用，如微应用插件弹出的窗口 */
export function reserveZIndex(): number {
    return ++topZIndex
}

/**
 * 跟随 open 入栈 / 出栈，返回当前 z-index（未打开时为上一次的值，保证退场动画期间层级不跳）
 * 组件卸载时自动出栈
 */
export function useLayer(open: Ref<boolean>, options: LayerOptions | (() => LayerOptions) = {}): {
    zIndex: Ref<number>
    raise: () => void
    isTop: () => boolean
    /**
     * Esc：这一层在最上面才按返回处理并取消默认行为，别的层就不再处理这次按键
     * - reka 弹层接在 escape-key-down 上，其余的监听 window 的 keydown
     */
    onEscape: (event: KeyboardEvent) => void
    /** 这一层是最上面带遮罩的层时，设置遮罩的不透明度（0～1）；animate 为 false 时立即生效（跟手用） */
    setMaskOpacity: (opacity: number, animate?: boolean) => void
} {
    const zIndex = ref(BASE_Z_INDEX)
    let layer: Layer | undefined
    const resolve = () => typeof options === 'function' ? options() : options

    const close = () => {
        if (layer) {
            remove(layer)
            layer = undefined
        }
    }

    const raise = () => {
        if (!open.value) {
            return
        }
        close()
        layer = push(resolve())
        zIndex.value = layer.zIndex
    }

    watch(open, value => value ? raise() : close(), {immediate: true})
    onScopeDispose(close)

    const setMaskOpacity = (opacity: number, animate = false) => {
        const el = maskElement.value
        if (el && layer && maskLayer.value === layer) {
            el.style.transition = animate ? MASK_RESTORE : 'none'
            el.style.opacity = opacity < 1 ? String(opacity) : ''
        }
    }

    const isTop = () => !!layer && layers.at(-1) === layer

    const onEscape = (event: KeyboardEvent) => {
        if (!event.defaultPrevented && isTop()) {
            event.preventDefault()
            layer?.onBack?.()
        }
    }

    return {zIndex, raise, isTop, onEscape, setMaskOpacity}
}

/** 有没有打开的浮层 */
export function hasLayer(): boolean {
    return layers.length > 0
}

/**
 * 把返回手势交给最上面的浮层
 * 返回 true 表示有浮层接住了（调用方不要再返回上一页）
 */
export function closeTopLayer(): boolean {
    const layer = layers.at(-1)
    layer?.onBack?.()
    return !!layer
}

/** 关闭所有带遮罩的浮层（从上到下，如跳到消息页前清掉遮住页面的弹窗、抽屉） */
export function closeMaskedLayers(): void {
    for (const layer of [...layers].reverse()) {
        if (layer.mask) {
            layer.onBack?.()
        }
    }
}
