<script setup lang="ts">
/**
 * 页面栈中的一层：给层内的 useRoute() 提供本层自己的路由，底下的页面不会跟着栈顶的地址变化
 * 一层里切换过的页面（底栏各 Tab）用 keep-alive 保留状态；页面铺满本层自己滚动
 */
import {computed, provide, reactive, type ComputedRef} from 'vue'
import {RouterView, routeLocationKey, type RouteLocationNormalizedLoaded} from 'vue-router'

const props = defineProps<{route: RouteLocationNormalizedLoaded}>()

const fields = {} as Record<string, ComputedRef<unknown>>
for (const key of Object.keys(props.route)) {
    fields[key] = computed(() => props.route[key as keyof RouteLocationNormalizedLoaded])
}
provide(routeLocationKey, reactive(fields) as unknown as RouteLocationNormalizedLoaded)
</script>

<template>
    <RouterView v-slot="{Component}" :route="route">
        <KeepAlive>
            <component :is="Component" class="absolute inset-0 overflow-auto" />
        </KeepAlive>
    </RouterView>
</template>
