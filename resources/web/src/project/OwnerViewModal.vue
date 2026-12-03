<script setup lang="ts">
/**
 * 部门负责人视角设置（命令 project.ownerView）
 * - 默认：开关「在项目列表中启用」+ 部门范围；scopeOnly：只选部门范围（负责人仪表盘用）
 * - 部门多于一个时可清空 / 全选 / 反选；一个都不选不能确定
 */
import {computed, onScopeDispose, ref} from 'vue'
import {Users} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {useOwnerViewStore} from './owner-view'

const ownerView = useOwnerViewStore()

const open = ref(false)
const scopeOnly = ref(false)
const ids = ref<number[]>([])
const enabled = ref(false)
const loading = ref(false)

const departments = computed(() => ownerView.departments.map(item => ({id: Number(item.id), name: item.name ?? ''})))
const showList = computed(() => scopeOnly.value || enabled.value)

onScopeDispose(registerCommand('project.ownerView', options => {
    if (!ownerView.available) {
        return false
    }
    scopeOnly.value = !!options?.scopeOnly
    ids.value = [...ownerView.ids]
    enabled.value = ownerView.enabled
    open.value = true
}))

function invert() {
    const selected = new Set(ids.value)
    ids.value = departments.value.map(({id}) => id).filter(id => !selected.has(id))
}

async function apply() {
    loading.value = true
    try {
        await ownerView.update(scopeOnly.value ? {ids: ids.value} : {ids: ids.value, enabled: enabled.value})
        open.value = false
    } catch (error) {
        void dialog.error({content: error instanceof ApiError && error.message ? error.message : $L('切换失败')})
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="scopeOnly ? $L('选择团队范围') : $L('项目负责人视角')">
        <DooAlert type="info" show-icon>
            {{ scopeOnly ? $L('选择需要统计的部门，包含所选部门及其所有下级部门。') : $L('部门范围与负责人仪表盘保持一致；开启后，可只读查看范围内成员参与的项目和任务。') }}
        </DooAlert>
        <div v-if="!scopeOnly" class="mx-2 mt-3.5 mb-1 flex items-center justify-between gap-4">
            <div class="flex min-w-0 flex-col gap-[3px]">
                <strong class="font-medium">{{ $L('在项目列表中启用') }}</strong>
                <span class="text-[12px] leading-[18px] text-text-3">{{ $L('开启后在项目列表中显示额外的只读项目') }}</span>
            </div>
            <DooSwitch v-model="enabled" />
        </div>
        <template v-if="showList">
            <div v-if="departments.length > 1" class="mx-2 mt-3 flex justify-end gap-3.5">
                <a href="javascript:void(0)" class="text-primary" @click="ids = []">{{ $L('清空') }}</a>
                <a href="javascript:void(0)" class="text-primary" @click="ids = departments.map(({id}) => id)">{{ $L('全选') }}</a>
                <a href="javascript:void(0)" class="text-primary" @click="invert">{{ $L('反选') }}</a>
            </div>
            <!-- 每行铺满、复选框靠右；行距由行自己的内边距给，去掉组件自带的间距 -->
            <DooCheckboxGroup v-model="ids" vertical class="mt-2.5 flex! w-full items-stretch! gap-0! py-0!">
                <label v-for="dept in departments" :key="dept.id" class="flex cursor-pointer items-center px-3 py-2.5">
                    <span class="mr-2.5 flex size-7 items-center justify-center rounded-full bg-group-department text-[16px] text-on-accent">
                        <DooIcon :icon="Users" />
                    </span>
                    <span class="mr-3 min-w-0 flex-1 truncate">{{ dept.name }}</span>
                    <DooCheckbox :value="dept.id" />
                </label>
            </DooCheckboxGroup>
        </template>
        <template #footer>
            <DooButton :disabled="loading" @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :disabled="ids.length === 0" :loading="loading" @click="apply">{{ $L('确定') }}</DooButton>
        </template>
    </DooModal>
</template>
