/**
 * 长列表按需渲染（看板列、表格）：只渲染滚动容器可视区附近（上下各多出一段）的任务，其余用同高的占位
 * - 没看到过的用调用方给的默认高度占位，看到过再滚走的用它实际的高度
 * - 根元素在第一个任务挂载时才取（那时模板 ref 已就绪）
 *
 * const lazy = useLazyRender(() => scroll.value?.scrollElement)
 * <div v-lazy="key" :style="lazy.visible(key) ? undefined : {height: `${lazy.height(key, 146)}px`}">
 */
import {onBeforeUnmount, reactive, type Directive} from 'vue'

/** 可视区上下多渲染这么多 */
const PRELOAD = 160

interface ItemState {
    visible: boolean
    height: number
}

export type LazyRender = ReturnType<typeof useLazyRender>

export function useLazyRender(root: () => HTMLElement | null | undefined) {
    const states = reactive(new Map<string, ItemState>())
    let observer: IntersectionObserver | undefined

    function ensureObserver(): IntersectionObserver {
        observer ??= new IntersectionObserver(entries => {
            for (const entry of entries) {
                const key = (entry.target as HTMLElement).dataset['lazy']
                if (!key) {
                    continue
                }
                const prev = states.get(key)
                if (entry.isIntersecting) {
                    states.set(key, {visible: true, height: prev?.height ?? 0})
                } else if (prev?.visible !== false) {
                    // 刚滚出去：记下渲染时的高度给占位用
                    states.set(key, {visible: false, height: prev?.visible ? entry.boundingClientRect.height : prev?.height ?? 0})
                }
            }
        }, {root: root() ?? null, rootMargin: `${PRELOAD}px 0px`})
        return observer
    }

    const vLazy: Directive<HTMLElement, string> = {
        mounted(el, {value}) {
            el.dataset['lazy'] = value
            ensureObserver().observe(el)
        },
        updated(el, {value, oldValue}) {
            if (value !== oldValue) {
                el.dataset['lazy'] = value
            }
        },
        beforeUnmount(el) {
            observer?.unobserve(el)
        },
    }

    onBeforeUnmount(() => observer?.disconnect())

    return {
        vLazy,
        visible: (key: string) => states.get(key)?.visible === true,
        /** 占位高度 */
        height: (key: string, fallback: number) => states.get(key)?.height || fallback,
        /** 直接标为可见（如拖进来的任务，落点就在眼前） */
        show: (key: string) => states.set(key, {visible: true, height: states.get(key)?.height ?? 0}),
    }
}
