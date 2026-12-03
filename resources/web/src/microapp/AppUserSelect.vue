<script lang="ts">
/**
 * 应用 selectUsers 打开的选人弹窗：每个宿主容器（窗口容器、Electron 外部应用宿主页、浏览器桥接页）挂一个
 */
import {reactive} from 'vue'
import type {SelectKey, SelectOptions} from '@/user/select/items'

const state = reactive({
    open: false,
    value: [] as SelectKey[],
    options: {} as SelectOptions,
})

let settle: ((keys: SelectKey[] | null) => void) | null = null

function finish(keys: SelectKey[] | null) {
    const done = settle
    settle = null
    done?.(keys)
}

/** 打开选人弹窗，确定时返回选中的，取消时为 null；上一次没结束的当作取消 */
export function selectUsers(value: SelectKey[], options: SelectOptions): Promise<SelectKey[] | null> {
    finish(null)
    state.value = value
    state.options = options
    state.open = true
    return new Promise(resolve => {
        settle = resolve
    })
}
</script>

<script setup lang="ts">
import UserSelectModal from '@/user/select/UserSelectModal.vue'

function onOpen(open: boolean) {
    // 确定时先发 submit 再关；关掉后没结束的当作取消
    if (!open) {
        setTimeout(() => finish(null))
    }
}
</script>

<template>
    <UserSelectModal
        v-model:open="state.open"
        v-model:value="state.value"
        v-bind="state.options"
        @update:open="onOpen"
        @submit="finish"
    />
</template>
