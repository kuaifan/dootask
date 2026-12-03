<script setup lang="ts">
/**
 * 通用菜单（ui/menu.ts）的出口，在 LayerHost 里挂一次
 * - 新的请求来了：开着就先收起，等收起生效再在新位置弹出
 * - 开 / 关通知的是这一次菜单所属的请求（换目标时收起通知旧的，弹出通知新的）
 * - 选中菜单项先收起再回调，回调里可以接着在同一个元素上弹出下一个菜单
 * - 每次弹出都重新挂载：Teleport 在挂载时就定下了在 body 里的位置，常驻的话会排在之后打开的弹窗前面，
 *   reka 把 DOM 里靠后的层当作上层，点弹窗里面就不算点菜单外面，菜单关不掉
 */
import {nextTick, ref, useTemplateRef, watch} from 'vue'
import DooDropdown from '../DooDropdown.vue'
import type {DropdownOption} from '../dropdown'
import {menuOpen, menuRequest, type MenuRequest} from '../menu'

const dropdown = useTemplateRef<InstanceType<typeof DooDropdown>>('dropdown')
let active: MenuRequest | null = null
const serial = ref(0)

watch(menuRequest, async request => {
    if (!request) {
        return
    }
    if (menuOpen.value) {
        menuOpen.value = false
        await nextTick()
    }
    // 重新挂载后，等新的菜单项传到 DooDropdown 再弹出
    serial.value++
    await nextTick()
    if (menuRequest.value === request) {
        dropdown.value?.openAt(request.target, request.anchor)
    }
})

watch(menuOpen, open => {
    if (open) {
        active = menuRequest.value
        active?.onOpenChange?.(true)
    } else {
        active?.onOpenChange?.(false)
        active = null
    }
})

// 先收起再执行：选中后接着对同一个元素弹出下一个菜单时，不会被当成再点一次而收起
function onCommand(_command: DropdownOption['command'], item: DropdownOption) {
    const request = active
    menuOpen.value = false
    request?.onSelect?.(item)
}
</script>

<template>
    <DooDropdown
        :key="serial"
        ref="dropdown"
        v-model:open="menuOpen"
        trigger="manual"
        :placement="menuRequest?.placement ?? 'bottom'"
        :items="menuRequest?.items ?? []"
        :grid="menuRequest?.grid"
        :grid-title="menuRequest?.gridTitle"
        @command="onCommand"
    >
        <template v-if="menuRequest?.header" #header>
            <component :is="menuRequest.header" />
        </template>
    </DooDropdown>
</template>
