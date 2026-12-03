<script setup lang="ts">
/**
 * 团队管理左侧部门栏：默认部门 + 按层级缩进的部门树，底部"新建部门"
 * - 点部门筛选成员，再点一次取消；菜单打开时该项也高亮
 * - 头像为负责人（悬停"部门负责人"），没有时为第一个部门管理员，"+n"为其余部门管理员数
 * - 菜单：添加子部门（未到第 3 层）、部门交流群（有群时）、同步部门成员、编辑、删除
 */
import {ref} from 'vue'
import {Ellipsis, Network, Plus} from 'lucide-vue-next'
import {post} from '@/api/client'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import UserAvatarTip from '@/user/UserAvatarTip.vue'
import DepartmentModal from './DepartmentModal.vue'
import {canAddChild, departmentAvatar, type TeamDepartment, type TeamDepartmentNode} from './team'

const {departments} = defineProps<{
    departments: TeamDepartmentNode[]
}>()

const emit = defineEmits<{
    /** 部门有增删改：重拉部门和成员 */
    changed: []
    /** 同步了成员：重拉成员 */
    synced: []
}>()

/** 选中的部门：-1 不限，0 默认部门 */
const selected = defineModel<number>('selected', {default: -1})
const menuId = ref<number | null>(null)
const modalOpen = ref(false)
const modalSource = ref<Partial<TeamDepartment>>({})

function toggle(id: number) {
    selected.value = selected.value === id ? -1 : id
}

function menuItems(node: TeamDepartmentNode): DropdownOption[] {
    return [
        ...canAddChild(node) ? [{label: $L('添加子部门'), command: 'add'}] : [],
        ...node.dialog_id > 0 ? [{label: $L('部门交流群'), command: 'dialog'}] : [],
        {label: $L('同步部门成员'), command: 'sync'},
        {label: $L('编辑'), command: 'edit'},
        {label: $L('删除'), command: 'delete', danger: true},
    ]
}

function openModal(source: Partial<TeamDepartment>) {
    modalSource.value = source
    modalOpen.value = true
}

function sync(node: TeamDepartmentNode) {
    if (!departments.some(item => item.parent_id === node.id)) {
        void dialog.warning({title: $L('同步部门成员'), content: $L('当前部门没有子部门，无需同步')})
        return
    }
    void dialog.confirm({
        title: $L('同步部门成员'),
        content: `${$L('你确定要同步部门成员吗？')}<br><b>${$L('注：此操作会同步子部门成员到当前部门')}</b>`,
        okType: 'warning',
        onOk: async () => {
            const {msg} = await post('users/department/sync', {id: node.id})
            emit('synced')
            return msg
        },
    })
}

function remove(node: TeamDepartmentNode) {
    void dialog.confirm({
        title: $L('删除部门'),
        content: `${$L('你确定要删除【(*)】部门吗？', node.name)}<br><b>${$L('注意：此操作不可恢复，部门下的成员将移至默认部门。')}</b>`,
        okType: 'danger',
        onOk: async () => {
            const {msg} = await post('users/department/del', {id: node.id})
            if (selected.value === node.id) {
                selected.value = -1
            }
            emit('changed')
            return msg
        },
    })
}

function onCommand(node: TeamDepartmentNode, command: DropdownOption['command']) {
    switch (command) {
        case 'add':
            openModal({parent_id: node.id})
            break
        case 'dialog':
            runCommand('dialog.open', node.dialog_id)
            break
        case 'sync':
            sync(node)
            break
        case 'edit':
            openModal(node)
            break
        case 'delete':
            remove(node)
            break
    }
}

const itemClass = (active: boolean) => [
    'group flex h-10 cursor-pointer items-center gap-2 rounded-md pr-1 transition-colors',
    active ? 'bg-fill text-text' : 'text-text-2 hover:bg-fill-hover',
]
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <ul class="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
            <li :class="itemClass(selected === 0 || menuId === 0)" class="pl-2" @click="toggle(0)">
                <DooIcon :icon="Network" class="shrink-0 text-[18px] text-text-3" />
                <span class="min-w-0 flex-1 truncate">{{ $L('默认部门') }}</span>
                <DooDropdown
                    :items="[{label: $L('添加子部门'), command: 'add'}]"
                    placement="bottom-end"
                    @update:open="menuId = $event ? 0 : null"
                    @command="openModal({parent_id: 0})"
                    @click.stop
                >
                    <button type="button" class="flex size-7 cursor-pointer items-center justify-center rounded text-text-3 hover:bg-fill-hover">
                        <DooIcon :icon="Ellipsis" />
                    </button>
                </DooDropdown>
            </li>
            <li
                v-for="node in departments"
                :key="node.id"
                :class="itemClass(selected === node.id || menuId === node.id)"
                :style="{paddingLeft: `${8 + (node.depth + 1) * 16}px`}"
                @click="toggle(node.id)"
            >
                <div class="flex shrink-0 items-center gap-1">
                    <UserAvatarTip :userid="departmentAvatar(node).userid" :size="20">
                        <p v-if="departmentAvatar(node).owner" class="font-semibold">{{ $L('部门负责人') }}</p>
                        <p v-else-if="departmentAvatar(node).userid > 0">{{ $L('部门管理员') }}</p>
                    </UserAvatarTip>
                    <span v-if="departmentAvatar(node).more > 0" class="text-[12px] text-text-3">+{{ departmentAvatar(node).more }}</span>
                </div>
                <span class="min-w-0 flex-1 truncate">{{ node.name }}</span>
                <DooDropdown
                    :items="menuItems(node)"
                    placement="bottom-end"
                    @update:open="menuId = $event ? node.id : null"
                    @command="onCommand(node, $event)"
                    @click.stop
                >
                    <button type="button" class="flex size-7 cursor-pointer items-center justify-center rounded text-text-3 hover:bg-fill-hover">
                        <DooIcon :icon="Ellipsis" />
                    </button>
                </DooDropdown>
            </li>
        </ul>
        <div class="shrink-0 pt-4">
            <DooButton type="primary" :icon="Plus" block @click="openModal({})">{{ $L('新建部门') }}</DooButton>
        </div>
        <DepartmentModal v-model:open="modalOpen" :departments="departments" :source="modalSource" @saved="emit('changed')" />
    </div>
</template>
