/**
 * 文字提示指令 v-tooltip：全页共用一个提示框，鼠标移到哪个元素就挪过去换文字，元素本身不建组件实例
 *
 * - v-tooltip="$L('编辑')"：默认在上方；修饰符 .top / .bottom / .left / .right 指定方向
 * - v-tooltip="{content, disabled, placement}"：按条件禁用、动态指定方向
 * - v-tooltip.overflow="name"：只在元素的文字被截断时提示（列表标题等）；不传文字时提示元素自己的文字
 * - 文字里的换行（\n）照样换行
 * - 只认鼠标悬停：触屏不显示；按下鼠标时收起。悬停 300ms 出现，已有提示时移到相邻元素上直接换过去
 * - 只放纯文字；要放富内容或能移进去操作的，用 DooPopover（trigger="hover"）
 */
import type {Directive, DirectiveBinding} from 'vue'
import {arrow, autoUpdate, computePosition, flip, offset, shift} from '@floating-ui/dom'
import {aboveLayers} from './layer/stack'
import {COLLISION_PADDING, hostZIndex, type Side} from './popper'

export type TooltipValue = string | number | null | undefined | {
    content?: string | number | null
    disabled?: boolean
    placement?: Side
}

interface TooltipOptions {
    content: string
    disabled: boolean
    placement: Side
    overflow: boolean
}

type TooltipModifier = Side | 'overflow'

const SHOW_DELAY = 300
// 收起后这么久内移到别的元素上，直接显示不再等
const SWITCH_WINDOW = 150
const OFFSET = 8
const SIDES: Side[] = ['top', 'bottom', 'left', 'right']

const options = new WeakMap<HTMLElement, TooltipOptions>()
let tip: HTMLElement | undefined
let tipText: HTMLElement
let tipArrow: HTMLElement
let current: HTMLElement | undefined
let pending: HTMLElement | undefined
let showTimer: ReturnType<typeof setTimeout> | undefined
let hiddenAt = 0
let stopTrack: (() => void) | undefined

function ensureTip(): HTMLElement {
    if (!tip) {
        tip = document.createElement('div')
        tip.className = 'doo-tooltip'
        tip.setAttribute('role', 'tooltip')
        tipText = document.createElement('span')
        tipArrow = document.createElement('span')
        tipArrow.className = 'doo-tooltip-arrow'
        tip.append(tipText, tipArrow)
        document.body.append(tip)
    }
    return tip
}

function parse({value, modifiers}: DirectiveBinding<TooltipValue, TooltipModifier>): TooltipOptions {
    const raw = value !== null && typeof value === 'object' ? value : {content: value}
    return {
        content: raw.content == null ? '' : String(raw.content),
        disabled: !!raw.disabled,
        placement: raw.placement ?? SIDES.find(side => modifiers[side]) ?? 'top',
        overflow: !!modifiers.overflow,
    }
}

function textOf(el: HTMLElement): string {
    const {content, overflow} = options.get(el)!
    return content || (overflow ? el.textContent?.trim() ?? '' : '')
}

function usable(el: HTMLElement): boolean {
    const {disabled, overflow} = options.get(el)!
    if (disabled || !textOf(el)) {
        return false
    }
    return !overflow || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
}

function position() {
    const el = current
    if (!el || !tip) {
        return
    }
    if (!el.isConnected) {
        hide()
        return
    }
    const box = tip
    void computePosition(el, box, {
        strategy: 'fixed',
        placement: options.get(el)!.placement,
        middleware: [offset(OFFSET), flip({padding: COLLISION_PADDING}), shift({padding: COLLISION_PADDING}), arrow({element: tipArrow, padding: 6})],
    }).then(({x, y, placement, middlewareData}) => {
        box.style.left = `${Math.round(x)}px`
        box.style.top = `${Math.round(y)}px`
        box.dataset.side = placement.split('-')[0]
        const {x: arrowX, y: arrowY} = middlewareData.arrow ?? {}
        tipArrow.style.left = arrowX == null ? '' : `${arrowX}px`
        tipArrow.style.top = arrowY == null ? '' : `${arrowY}px`
    })
}

function show(el: HTMLElement) {
    pending = undefined
    if (!el.isConnected || !usable(el)) {
        return
    }
    const box = ensureTip()
    current = el
    tipText.textContent = textOf(el)
    // 盖在已打开的弹窗与浮层上
    box.style.zIndex = String(Math.max(aboveLayers(), hostZIndex(el) + 1))
    box.dataset.visible = ''
    stopTrack?.()
    stopTrack = autoUpdate(el, box, position)
}

function hide() {
    clearTimeout(showTimer)
    pending = undefined
    if (!current) {
        return
    }
    current = undefined
    hiddenAt = Date.now()
    delete tip?.dataset.visible
    stopTrack?.()
    stopTrack = undefined
}

function onEnter(event: PointerEvent) {
    if (event.pointerType !== 'mouse') {
        return
    }
    const el = event.currentTarget as HTMLElement
    clearTimeout(showTimer)
    if (current || Date.now() - hiddenAt < SWITCH_WINDOW) {
        show(el)
        return
    }
    pending = el
    showTimer = setTimeout(() => show(el), SHOW_DELAY)
}

function onLeave(event: PointerEvent) {
    const el = event.currentTarget as HTMLElement
    if (current === el) {
        hide()
    } else if (pending === el) {
        clearTimeout(showTimer)
        pending = undefined
    }
}

export const vTooltip: Directive<HTMLElement, TooltipValue, TooltipModifier> = {
    mounted(el, binding) {
        options.set(el, parse(binding))
        el.addEventListener('pointerenter', onEnter)
        el.addEventListener('pointerleave', onLeave)
        el.addEventListener('pointerdown', hide)
    },
    updated(el, binding) {
        options.set(el, parse(binding))
        if (current !== el) {
            return
        }
        if (usable(el)) {
            tipText.textContent = textOf(el)
            position()
        } else {
            hide()
        }
    },
    beforeUnmount(el) {
        el.removeEventListener('pointerenter', onEnter)
        el.removeEventListener('pointerleave', onLeave)
        el.removeEventListener('pointerdown', hide)
        if (current === el || pending === el) {
            hide()
        }
        options.delete(el)
    },
}
