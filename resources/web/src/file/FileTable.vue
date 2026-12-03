<script setup lang="ts">
/**
 * 文件表格视图：铺满剩余高度、内部滚动；列为 文件名、大小、类型、所有者、最后修改，均可排序
 * - 共享标记同网格视图（见 FileGrid）；名称单元格带 data-id，供定位、抖动高亮
 * - 排序由使用方保存（v-model:sort）
 * - 剪切中的项名称变淡；编辑名称的项名称换成输入框；行右键发 menu
 */
import {computed} from 'vue'
import {Users} from 'lucide-vue-next'
import {$L} from '@/i18n'
import DooTable from '@/ui/DooTable.vue'
import EmptyIcon from '@/ui/EmptyIcon.vue'
import type {TableColumn, TableRowKey, TableSort} from '@/ui/table'
import UserAvatar from '@/user/UserAvatar.vue'
import UserAvatarTip from '@/user/UserAvatarTip.vue'
import UserName from '@/user/UserName.vue'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import FileIcon from './FileIcon.vue'
import type {FileEditing} from './FileGrid.vue'
import FileNameInput from './FileNameInput.vue'
import {fileFullName, fileTypeName} from './list'
import type {FileItem} from './store'

const {files, parentShare = false, shearIds = [], editing = null} = defineProps<{
    files: FileItem[]
    parentShare?: boolean
    shearIds?: number[]
    editing?: FileEditing | null
}>()

const selection = defineModel<TableRowKey[]>('selection', {required: true})
const sort = defineModel<TableSort | null>('sort', {required: true})
const editName = defineModel<string>('editName', {default: ''})

const emit = defineEmits<{
    open: [file: FileItem]
    menu: [file: FileItem, point: {x: number, y: number}]
    editSubmit: []
    editCancel: []
}>()

const user = useUserStore()

// 拦下冒泡，不再触发外层空白处的新建菜单
function onContextmenu(file: FileItem, event: MouseEvent) {
    event.preventDefault()
    event.stopPropagation()
    emit('menu', file, {x: event.clientX, y: event.clientY})
}

const columns = computed<TableColumn<FileItem>[]>(() => [
    {key: 'name', title: $L('文件名'), minWidth: 300, sortable: true},
    {key: 'size', title: $L('大小'), width: 110, resizable: true, sortable: true},
    {key: 'type', title: $L('类型'), width: 110, resizable: true, sortable: true, ellipsis: true, value: fileTypeName},
    {key: 'userid', title: $L('所有者'), width: 130, resizable: true, sortable: true},
    {key: 'updated_at', title: $L('最后修改'), width: 168, resizable: true, sortable: true},
])
</script>

<template>
    <DooTable
        v-model:selection="selection"
        v-model:sort="sort"
        :columns="columns"
        :data="files"
        selectable
        stripe
        fill
        @row-click="emit('open', $event)"
        @row-contextmenu="onContextmenu"
    >
        <template #cell-name="{row}">
            <div class="flex items-center" :class="shearIds.includes(row.id) && 'opacity-38'" :data-id="row.id">
                <div class="mr-[46px] flex min-w-0 flex-1 items-center">
                    <FileIcon :type="row.type" :share="!!row.share" class="mr-2 size-[22px]" />
                    <FileNameInput
                        v-if="editing?.id === row.id"
                        v-model="editName"
                        :saving="editing.saving"
                        class="w-[98%]"
                        @submit="emit('editSubmit')"
                        @cancel="emit('editCancel')"
                    />
                    <span v-else class="truncate" :title="row.name">{{ fileFullName(row) }}</span>
                </div>
                <template v-if="row.share">
                    <DooIcon v-if="row.userid === user.userId" :icon="Users" class="mx-[3px] text-[16px] text-text-4" />
                    <UserAvatarTip v-else :userid="row.userid" :size="20" />
                </template>
                <UserAvatarTip v-else-if="parentShare" :userid="row.created_id" :size="20">
                    <p v-if="row.created_id !== row.userid"><strong>{{ $L('成员创建于') }}: {{ row.created_at }}</strong></p>
                    <p v-else>{{ $L('所有者创建于') }}: {{ row.created_at }}</p>
                </UserAvatarTip>
            </div>
        </template>
        <template #cell-size="{row}">
            {{ row.type === 'folder' ? '-' : formatSize(row.size) }}
        </template>
        <template #cell-userid="{row}">
            <div class="flex items-center gap-1.5">
                <UserAvatar :userid="row.userid" :size="18" :dot="false" />
                <UserName :userid="row.userid" class="truncate" />
            </div>
        </template>
        <template #empty>
            <div class="flex flex-col items-center py-12 text-text-3">
                <EmptyIcon class="text-[64px]" />
                <p class="mt-[18px] text-[14px] leading-none font-medium">{{ $L('没有任何文件') }}</p>
            </div>
        </template>
    </DooTable>
</template>
