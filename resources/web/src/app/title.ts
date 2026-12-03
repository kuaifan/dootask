/**
 * 页面标题：页面组件里调用 usePageTitle(() => 标题)，标题变化或地址变化时更新
 * 只在当前地址就是本页时写入，已离开的页面不会覆盖新页面的标题：
 * - 本页的路由记录（创建时取 RouterView 给的那条）要在当前地址的匹配里：keep-alive 缓存的页面停用后不写；
 *   同一页面换参数复用时（如切换项目）记录不变，跟着写
 * - 地址要等于 useRoute() 的地址：竖屏页面栈里它是本层自己的路由，被盖住的层不写，栈顶返回后再写回本层标题
 */
import {inject, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {matchedRouteKey, useRoute} from 'vue-router'
import {router} from './router'

export function usePageTitle(title: MaybeRefOrGetter<string>): void {
    const route = useRoute()
    const record = inject(matchedRouteKey, undefined)?.value
    const apply = () => {
        const value = toValue(title)
        const current = router.currentRoute.value
        if (value && current.path === route.path && (!record || current.matched.includes(record))) {
            document.title = value
        }
    }
    watch([() => toValue(title), () => router.currentRoute.value.path], apply, {immediate: true})
}
