<script setup lang="ts">
/**
 * WebDAV 路径冲突：同一拥有者同一目录里完整名称相同的文件，分页列出；可直接重命名，或关掉弹窗去文件页定位
 * 打开时加载第一页；每次加载把冲突组数通过 update:total 告诉外面（启用开关据此解禁）
 */
import {Copy, FolderOpen, Pencil, RefreshCw} from 'lucide-vue-next'
import {ref, watch} from 'vue'
import {toastApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {copyText} from '@/app/copy'
import {shakeFile} from '@/file/shake'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import type {TableColumn} from '@/ui/table'
import {useUserStore} from '@/user/store'
import {CONFLICT_PAGE_SIZE, type DavConflict, type DavConflictFile, fetchDavConflicts, renameDavConflict} from './system-setting'

const open = defineModel<boolean>('open', {default: false})
const total = defineModel<number>('total', {default: 0})

const user = useUserStore()
const loading = ref(false)
const list = ref<DavConflict[]>([])
const page = ref(1)

const columns: TableColumn<DavConflict>[] = [
    {key: 'owner', title: $L('拥有者'), minWidth: 120, maxWidth: 190},
    {key: 'path', title: $L('冲突路径'), minWidth: 200},
    {key: 'files', title: $L('冲突记录'), minWidth: 260},
]

async function load(target = page.value) {
    loading.value = true
    try {
        const result = await fetchDavConflicts(target)
        list.value = result.list
        page.value = result.page
        total.value = result.total
    } catch (error) {
        toastApiError(error)
    } finally {
        loading.value = false
    }
}

watch(open, value => {
    if (value) {
        void load(1)
    }
})

async function rename(row: DavConflict, file: DavConflictFile) {
    if (row.owner.userid !== user.info.userid) {
        const ok = await dialog.confirm({
            type: 'warning',
            okType: 'warning',
            title: $L('重命名其他成员的文件'),
            content: $L('你正在重命名(*)的私人文件，此操作会直接修改文件名称。', row.owner.nickname || row.owner.email || row.owner.userid),
        })
        if (!ok) {
            return
        }
    }
    void dialog.input({
        title: $L('重命名'),
        placeholder: $L('请输入新名称'),
        value: file.full_name,
        autofocus: true,
        onOk: value => {
            const name = value.trim()
            if (!name) {
                return $L('请输入新名称')
            }
            if (name === file.full_name) {
                return
            }
            return renameDavConflict(file.id, name).then(msg => {
                void load()
                return msg
            })
        },
    })
}

function locate(file: DavConflictFile) {
    open.value = false
    goForward({
        name: 'manage-file',
        params: file.location_parent_id > 0 ? {folderId: file.location_parent_id} : {},
        query: {board: file.location_board},
    })
    shakeFile(file.id)
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('WebDAV 路径冲突')" :width="800">
        <DooAlert type="warning">
            {{ $L('同一拥有者的同一目录中存在完整名称相同的文件，WebDAV 无法确定应访问哪一条。') }}
            <template #desc>{{ $L('请让对应拥有者在文件页面保留其中一条，并重命名或删除其余文件，然后刷新检测。') }}</template>
        </DooAlert>
        <div class="my-3 flex justify-end">
            <DooButton :loading="loading" :icon="RefreshCw" @click="load()">{{ $L('刷新检测') }}</DooButton>
        </div>
        <DooTable :columns="columns" :data="list" row-key="path" :loading="loading">
            <template #cell-owner="{row}">
                <div class="min-w-0">
                    <div class="truncate" :title="row.owner.nickname || '-'">{{ row.owner.nickname || '-' }}</div>
                    <div class="truncate text-[12px] text-text-3">{{ row.owner.email || '-' }} (ID: {{ row.owner.userid }})</div>
                </div>
            </template>
            <template #cell-path="{row}">
                <div class="flex items-start gap-1">
                    <span class="min-w-0 break-all">{{ row.path }}</span>
                    <DooButton
                        v-tooltip="$L('复制')"
                        class="shrink-0"
                        type="text"
                        size="small"
                        :icon="Copy"
                        :aria-label="$L('复制')"
                        @click="copyText(row.path)"
                    />
                </div>
            </template>
            <template #cell-files="{row}">
                <div class="flex flex-col gap-1.5">
                    <div v-for="file in row.files" :key="file.id" class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="min-w-0 break-all">{{ file.full_name }} <span class="text-text-3">(ID: {{ file.id }})</span></span>
                        <DooButton type="text" size="small" :icon="Pencil" @click="rename(row, file)">{{ $L('重命名') }}</DooButton>
                        <DooButton v-if="file.can_open_location" type="text" size="small" :icon="FolderOpen" @click="locate(file)">{{ $L('打开位置') }}</DooButton>
                    </div>
                </div>
            </template>
        </DooTable>
        <DooPage
            v-if="total > CONFLICT_PAGE_SIZE"
            v-model:current="page"
            class="mt-4"
            :page-size="CONFLICT_PAGE_SIZE"
            :total="total"
            show-total
            @update:current="load"
        />
    </DooModal>
</template>
