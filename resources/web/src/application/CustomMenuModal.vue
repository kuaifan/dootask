<script setup lang="ts">
/**
 * 自定义应用菜单（管理员，应用中心右上角「更多」打开，宽 760）
 * - 每个应用一项（折叠面板，一次展开一个），可复制、删除、新增
 * - 保存前校验应用 ID、菜单标题、菜单 URL；保存后刷新微应用列表
 */
import {ref, watch} from 'vue'
import {Plus} from 'lucide-vue-next'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import CustomMenuForm from './CustomMenuForm.vue'
import {createCustomMenu, duplicateCustomMenu, formatCustomMenu, normalizeCustomMenus, type CustomMenuDraft, type CustomMenuPayload} from './custom-menus'

const open = defineModel<boolean>('open', {default: false})

const menus = ref<CustomMenuDraft[]>([])
const expanded = ref('')
const loading = ref(false)
const saving = ref(false)

watch(open, show => {
    if (show) {
        void load()
    }
})

async function load() {
    menus.value = []
    loading.value = true
    try {
        const {data} = await post('system/microapp_menu', {type: 'get'})
        menus.value = normalizeCustomMenus(data)
        expanded.value = menus.value[0]?.uid ?? ''
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function add() {
    const draft = createCustomMenu()
    menus.value.push(draft)
    expanded.value = draft.uid
}

function duplicate(index: number) {
    const copy = duplicateCustomMenu(menus.value[index]!)
    menus.value.splice(index + 1, 0, copy)
    expanded.value = copy.uid
}

function remove(index: number) {
    menus.value.splice(index, 1)
}

async function save() {
    const list: CustomMenuPayload[] = []
    for (const draft of menus.value) {
        const payload = formatCustomMenu(draft)
        if (!payload) {
            void dialog.warning({title: $L('提示'), content: $L('请为每个菜单填写应用ID、菜单标题和有效的 URL。')})
            return
        }
        list.push(payload)
    }
    saving.value = true
    try {
        await post('system/microapp_menu', {type: 'save', list})
        toast.success($L('保存成功'))
        void useMicroAppStore().refresh()
    } catch (error) {
        alertApiError(error)
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('自定义应用菜单')" :width="760">
        <DooAlert type="info" show-icon class="mb-4">{{ $L('仅管理员可配置，保存后会在应用列表中生成对应菜单。') }}</DooAlert>
        <div v-if="loading" class="flex justify-center py-10"><DooSpin /></div>
        <template v-else>
            <div v-if="menus.length === 0" class="py-8 text-center text-text-3">{{ $L('暂无自定义菜单，请点击下方按钮新增。') }}</div>
            <DooCollapse v-else v-model="expanded" accordion simple>
                <DooCollapseItem v-for="(draft, index) in menus" :key="draft.uid" :name="draft.uid">
                    <template #title>
                        <div class="flex min-w-0 flex-1 items-center gap-2">
                            <div class="min-w-0 flex-1 truncate font-medium">{{ draft.id || $L('未命名应用') }}</div>
                            <DooButton size="small" @click.stop="duplicate(index)">{{ $L('复制') }}</DooButton>
                            <DooButton size="small" type="danger" @click.stop="remove(index)">{{ $L('删除') }}</DooButton>
                        </div>
                    </template>
                    <CustomMenuForm v-model="menus[index]" />
                </DooCollapseItem>
            </DooCollapse>
            <DooButton class="mt-4" type="dashed" block :icon="Plus" @click="add">{{ $L('新增菜单') }}</DooButton>
        </template>
        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
            <DooButton type="primary" :loading="saving" @click="save">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
