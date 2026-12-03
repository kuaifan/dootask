<script setup lang="ts">
/**
 * 权限设置抽屉（800 宽）：任务列权限、任务权限，每项勾选可操作的身份（项目负责人固定勾选）
 * - 标题旁刷新按钮（加载中转圈）；底部取消 / 修改（与项目设置一致：靠右，全屏时平分一行）
 */
import {ref, watch} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {RotateCw} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {loadPermissions, PERMISSION_KEYS, savePermissions, type PermissionKey, type Permissions} from './manage'
import SettingBlock from './SettingBlock.vue'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const empty = (): Permissions => Object.fromEntries(PERMISSION_KEYS.map(key => [key, []])) as unknown as Permissions
const fullscreen = useMediaQuery('(width < 768px)')
const form = ref<Permissions>(empty())
const loading = ref(0)

interface Row {
    key: PermissionKey
    label: string
    /** 多了任务负责人、任务协助人 */
    taskRoles?: boolean
}

const GROUPS: Array<{title: string, rows: Row[]}> = [
    {
        title: '任务列权限',
        rows: [
            {key: 'task_list_add', label: '添加列'},
            {key: 'task_list_update', label: '修改列'},
            {key: 'task_list_remove', label: '删除列'},
            {key: 'task_list_sort', label: '排序列'},
        ],
    },
    {
        title: '任务权限',
        rows: [
            {key: 'task_add', label: '添加任务'},
            {key: 'task_update', label: '修改任务', taskRoles: true},
            {key: 'task_time', label: '修改时间', taskRoles: true},
            {key: 'task_status', label: '修改状态', taskRoles: true},
            {key: 'task_archived', label: '归档任务', taskRoles: true},
            {key: 'task_remove', label: '删除任务', taskRoles: true},
            {key: 'task_move', label: '移动任务', taskRoles: true},
        ],
    },
]

async function run(action: () => Promise<Permissions>, success?: string) {
    loading.value++
    try {
        form.value = await action()
        if (success) {
            toast.success(success)
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

const reload = () => run(() => loadPermissions(projectId))

watch(open, show => {
    if (show) {
        form.value = empty()
        void reload()
    }
})
</script>

<template>
    <DooDrawer v-model:open="open" :size="800">
        <div class="absolute inset-0 flex flex-col">
            <div class="flex items-center px-5 pt-5 pb-6 text-[20px] leading-none font-medium text-text">
                {{ $L('权限设置') }}
                <span class="mt-0.5 ml-1 flex size-3.5 items-center text-[14px]">
                    <DooSpin v-if="loading > 0" />
                    <DooIcon v-else :icon="RotateCw" class="ml-[3px] cursor-pointer" @click="reload" />
                </span>
            </div>
            <DooForm class="relative mb-5 min-h-0 flex-1 overflow-auto px-[25px]">
                <SettingBlock v-for="group in GROUPS" :key="group.title" :title="$L(group.title)">
                    <DooFormItem v-for="row in group.rows" :key="row.key" :label="$L(row.label)">
                        <DooCheckboxGroup v-model="form[row.key]">
                            <DooCheckbox :value="1" disabled>{{ $L('项目负责人') }}</DooCheckbox>
                            <template v-if="row.taskRoles">
                                <DooCheckbox :value="3">{{ $L('任务负责人') }}</DooCheckbox>
                                <DooCheckbox :value="4">{{ $L('任务协助人') }}</DooCheckbox>
                            </template>
                            <DooCheckbox :value="2">{{ $L('项目成员') }}</DooCheckbox>
                        </DooCheckboxGroup>
                    </DooFormItem>
                </SettingBlock>
            </DooForm>
            <div class="flex shrink-0 justify-end gap-4 border-t border-separator px-[25px] py-4" :class="fullscreen ? '*:min-w-0 *:flex-1' : '*:min-w-[100px]'">
                <DooButton size="large" @click="open = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" size="large" :loading="loading > 0" @click="run(() => savePermissions(projectId, form), $L('修改成功'))">{{ $L('修改') }}</DooButton>
            </div>
        </div>
    </DooDrawer>
</template>
