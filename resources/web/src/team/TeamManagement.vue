<script setup lang="ts">
/**
 * 团队管理（主框架抽屉 team；签到设置里以签到模式打开）：左侧部门栏 + 右侧成员表
 * - 部门栏可收起、拖宽（100–900，记在本地）；竖屏默认收起，展开时占满，点选部门后自动收起
 * - 签到模式：筛选和表格多人脸图片、MAC 地址，编辑弹窗多签到字段
 */
import {computed, onMounted, reactive, ref, watch} from 'vue'
import {useLocalStorage} from '@vueuse/core'
import {CloudUpload, Mail, PanelLeft, UserPlus} from 'lucide-vue-next'
import {get, post} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {usePagedList, type PageData} from '@/api/paged'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import DrawerSearchItem from '@/shell/DrawerSearchItem.vue'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import DooResizeLine from '@/ui/DooResizeLine.vue'
import type {TableColumn} from '@/ui/table'
import CreateUserModal from './CreateUserModal.vue'
import DepartmentPanel from './DepartmentPanel.vue'
import DisableUserModal from './DisableUserModal.vue'
import ImportUserModal from './ImportUserModal.vue'
import {
    type ConfirmOperation,
    emptyFilter,
    filterKeys,
    hasIdentity,
    loadDepartments,
    macText,
    operationConfirm,
    type TeamDepartmentNode,
    type TeamFilter,
    type TeamUser,
    userDepartments,
    userLabel,
    userMenuItems,
} from './team'
import UserEditModal from './UserEditModal.vue'

const {checkinMode = false} = defineProps<{
    checkinMode?: boolean
}>()

const filter = reactive<TeamFilter>(emptyFilter())
const filtering = ref(false)
/** 列表按"离职"筛选时多显示离职时间 */
const showDisableTime = ref(false)
const departments = ref<TeamDepartmentNode[]>([])
const departmentLoading = ref(false)
const selected = ref(-1)
const panelWidth = useLocalStorage('management.departmentWidth', 239)
const collapsed = ref(windowState.portrait)
/** 竖屏展开部门栏时占满，成员表让位 */
const panelFull = computed(() => windowState.portrait && !collapsed.value)

const current = ref<TeamUser | null>(null)
const editOpen = ref(false)
const disableOpen = ref(false)
const createOpen = ref(false)
const importOpen = ref(false)

watch(() => windowState.portrait, value => {
    collapsed.value = value
})

const {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize} = usePagedList(async (pageNo, pagesize) => {
    filtering.value = Object.keys(filterKeys(filter, checkinMode, -1)).length > 0
    showDisableTime.value = filter.disable === 'yes'
    const {data} = await get<PageData<TeamUser>>('users/lists', {
        keys: filterKeys(filter, checkinMode, selected.value),
        get_checkin_data: checkinMode ? 1 : 0,
        page: pageNo,
        pagesize,
    })
    return data
}, () => $L('没有相关的成员'))

const checkinColumns = (): TableColumn<TeamUser>[] => [
    {key: 'checkin_face', title: $L('人脸图片'), minWidth: 80, value: row => row.checkin_face ? $L('已上传') : '-'},
    {key: 'checkin_mac', title: $L('MAC地址'), minWidth: 80},
]

const columns = computed<TableColumn<TeamUser>[]>(() => [
    {key: 'userid', title: 'ID', width: 80},
    {key: 'email', title: $L('邮箱'), minWidth: 160},
    {key: 'tel', title: $L('电话'), minWidth: 80, ellipsis: true, value: row => row.tel || '-'},
    {key: 'nickname', title: $L('昵称'), minWidth: 80, ellipsis: true, value: row => row.nickname_original || '-'},
    {key: 'profession', title: $L('职位/职称'), minWidth: 80, ellipsis: true, value: row => row.profession || '-'},
    {key: 'department', title: $L('部门'), minWidth: 100, ellipsis: true},
    ...checkinMode ? checkinColumns() : [],
    {key: 'line_at', width: 168},
    {key: 'action', title: $L('操作'), width: 100, align: 'center'},
])

async function loadDepartmentList() {
    departmentLoading.value = true
    try {
        departments.value = await loadDepartments()
    } catch (error) {
        toastApiError(error)
    } finally {
        departmentLoading.value = false
    }
}

function refreshAll() {
    void loadDepartmentList()
    void load()
}

watch(selected, () => {
    if (windowState.portrait) {
        collapsed.value = true
    }
    void search()
})

function cancelFilter() {
    Object.assign(filter, emptyFilter())
    void search()
}

async function operate(user: TeamUser, data: Record<string, unknown>): Promise<string> {
    try {
        const {msg} = await post('users/operation', {userid: user.userid, ...data})
        return msg
    } finally {
        void load()
    }
}

function confirmOperation(user: TeamUser, type: ConfirmOperation) {
    void dialog.confirm({
        content: operationConfirm(type, userLabel(user)),
        onOk: () => operate(user, {type}),
    })
}

function remove(user: TeamUser) {
    void dialog.input({
        title: $L('删除帐号【(*)】', userLabel(user)),
        placeholder: $L('请输入删除原因'),
        okText: $L('确定删除'),
        onOk: value => value ? operate(user, {type: 'delete', delete_reason: value}) : $L('删除原因不能为空'),
    })
}

function onCommand(user: TeamUser, command: DropdownOption['command']) {
    switch (command) {
        case 'dialog':
            runCommand('dialog.openUser', user.userid)
            break
        case 'edit':
            current.value = user
            editOpen.value = true
            break
        case 'setdisable':
            current.value = user
            disableOpen.value = true
            break
        case 'delete':
            remove(user)
            break
        default:
            confirmOperation(user, command as ConfirmOperation)
    }
}

onMounted(refreshAll)
</script>

<template>
    <div class="absolute inset-0 flex flex-col p-5">
        <div class="mb-6 flex items-center gap-2 text-[20px] leading-none font-medium text-text">
            {{ $L('团队管理') }}
            <button
                v-tooltip="collapsed ? $L('展开部门') : $L('收起部门')"
                type="button"
                class="flex size-7 cursor-pointer items-center justify-center rounded text-text-2 hover:bg-fill-hover"
                @click="collapsed = !collapsed"
            >
                <DooIcon :icon="PanelLeft" class="text-[18px]" />
            </button>
            <DooSpin v-if="loading || departmentLoading" class="*:text-[14px]" />
        </div>
        <div class="flex min-h-0 flex-1">
            <template v-if="!collapsed">
                <DepartmentPanel
                    v-model:selected="selected"
                    class="shrink-0"
                    :class="panelFull ? 'flex-1' : 'border-r border-separator pr-3'"
                    :style="panelFull ? undefined : {width: `${panelWidth}px`}"
                    :departments="departments"
                    @changed="refreshAll"
                    @synced="load"
                />
                <DooResizeLine v-if="!panelFull" v-model="panelWidth" class="w-0.5 shrink-0" :min="100" :max="900" />
            </template>
            <div v-if="!panelFull" class="flex min-w-0 flex-1 flex-col" :class="collapsed ? '' : 'pl-5'">
                <div class="mb-3 flex flex-wrap items-center gap-x-[18px]">
                    <DrawerSearchItem :label="$L('关键词')">
                        <DooInput v-model="filter.key" clearable :placeholder="$L('邮箱、昵称、职位')" @enter="search" />
                    </DrawerSearchItem>
                    <DrawerSearchItem :label="$L('身份')" fit>
                        <DooSelect v-model="filter.identity">
                            <DooOption value="">{{ $L('全部') }}</DooOption>
                            <DooOption value="admin">{{ $L('管理员') }}</DooOption>
                            <DooOption value="noadmin">{{ $L('非管理员') }}</DooOption>
                            <DooOption value="temp">{{ $L('临时帐号') }}</DooOption>
                            <DooOption value="notemp">{{ $L('非临时帐号') }}</DooOption>
                        </DooSelect>
                    </DrawerSearchItem>
                    <DrawerSearchItem :label="$L('在职状态')" fit>
                        <DooSelect v-model="filter.disable">
                            <DooOption value="">{{ $L('在职') }}</DooOption>
                            <DooOption value="yes">{{ $L('离职') }}</DooOption>
                            <DooOption value="all">{{ $L('全部') }}</DooOption>
                        </DooSelect>
                    </DrawerSearchItem>
                    <template v-if="checkinMode">
                        <DrawerSearchItem :label="$L('人脸图片')" fit>
                            <DooSelect v-model="filter.checkin_face">
                                <DooOption value="">{{ $L('全部') }}</DooOption>
                                <DooOption value="yes">{{ $L('已上传') }}</DooOption>
                                <DooOption value="no">{{ $L('未上传') }}</DooOption>
                            </DooSelect>
                        </DrawerSearchItem>
                        <DrawerSearchItem :label="$L('MAC地址')">
                            <DooInput v-model="filter.checkin_mac" clearable :placeholder="$L('MAC地址')" @enter="search" />
                        </DrawerSearchItem>
                    </template>
                    <DrawerSearchItem v-else :label="$L('邮箱认证')" fit>
                        <DooSelect v-model="filter.email_verity">
                            <DooOption value="">{{ $L('全部') }}</DooOption>
                            <DooOption value="yes">{{ $L('已邮箱认证') }}</DooOption>
                            <DooOption value="no">{{ $L('未邮箱认证') }}</DooOption>
                        </DooSelect>
                    </DrawerSearchItem>
                    <DooSearchButton class="mb-3" :loading="loading" :filtering="filtering" @search="search" @refresh="load" @cancel-filter="cancelFilter" />
                    <div class="mb-3 flex gap-2">
                        <DooButton type="primary" :icon="UserPlus" @click="createOpen = true">{{ $L('创建用户') }}</DooButton>
                        <DooButton :icon="CloudUpload" @click="importOpen = true">{{ $L('批量导入') }}</DooButton>
                    </div>
                </div>
                <DooTable fill :columns="columns" :data="list" row-key="userid" :loading="loading" :empty-text="emptyText" stripe>
                    <template #cell-email="{row}">
                        <div class="flex min-w-0 items-center gap-1.5">
                            <span class="min-w-[50px] truncate" :title="row.email">{{ row.email }}</span>
                            <DooIcon v-if="row.email_verity" v-tooltip="$L('已邮箱认证')" :icon="Mail" class="shrink-0 text-[16px] text-primary" />
                            <DooTag v-if="row.is_principal" type="info" size="small" class="shrink-0">{{ $L('负责人') }}</DooTag>
                            <DooTag v-if="hasIdentity(row, 'ldap')" type="warning" size="small" class="shrink-0">LDAP</DooTag>
                            <DooTag v-if="hasIdentity(row, 'admin')" type="warning" size="small" class="shrink-0">{{ $L('管理员') }}</DooTag>
                            <DooTag v-if="hasIdentity(row, 'temp')" type="success" size="small" class="shrink-0">{{ $L('临时') }}</DooTag>
                            <DooTag v-if="hasIdentity(row, 'disable')" v-tooltip="`${$L('离职时间')}: ${row.disable_at ?? '-'}`" type="danger" size="small" class="shrink-0">{{ $L('离职') }}</DooTag>
                        </div>
                    </template>
                    <template #cell-department="{row}">
                        <div v-if="userDepartments(row, departments).length > 0" class="flex min-w-0 items-center gap-1.5">
                            <span class="min-w-0 truncate" :title="userDepartments(row, departments)[0]!.label">{{ userDepartments(row, departments)[0]!.name }}</span>
                            <span
                                v-if="userDepartments(row, departments).length > 1"
                                v-tooltip="userDepartments(row, departments).map(item => item.label).join('\n')"
                                class="shrink-0 rounded-full bg-fill px-1.5 text-[12px] text-text-2"
                            >{{ userDepartments(row, departments).length }}</span>
                        </div>
                        <template v-else>{{ $L('默认部门') }}</template>
                    </template>
                    <template #header-checkin_face>
                        <span class="text-warning">{{ $L('人脸图片') }}</span>
                    </template>
                    <template #header-checkin_mac>
                        <span class="text-warning">{{ $L('MAC地址') }}</span>
                    </template>
                    <template #cell-checkin_mac="{row}">
                        <div v-if="row.checkin_macs?.length" class="flex min-w-0 items-center gap-1.5">
                            <span class="min-w-0 truncate">{{ macText(row.checkin_macs[0]!) }}</span>
                            <span
                                v-if="row.checkin_macs.length > 1"
                                v-tooltip="row.checkin_macs.slice(1).map(macText).join('\n')"
                                class="shrink-0 rounded-full bg-fill px-1.5 text-[12px] text-text-2"
                            >+{{ row.checkin_macs.length - 1 }}</span>
                        </div>
                        <span v-else>-</span>
                    </template>
                    <template #header-line_at>
                        <span class="truncate">
                            <template v-if="showDisableTime"><span class="text-warning">{{ $L('离职时间') }}</span>/</template>{{ $L('最后在线') }}
                        </span>
                    </template>
                    <template #cell-line_at="{row}">
                        <div v-if="showDisableTime" class="text-warning">{{ row.disable_at || '-' }}</div>
                        <div>{{ row.line_at || '-' }}</div>
                    </template>
                    <template #cell-action="{row}">
                        <DooDropdown :items="userMenuItems(row)" placement="bottom" @command="onCommand(row, $event)">
                            <DooButton type="primary" size="small">{{ $L('操作') }}</DooButton>
                        </DooDropdown>
                    </template>
                </DooTable>
                <DooPage
                    class="mt-5 shrink-0 justify-center"
                    :current="page"
                    :page-size="pageSize"
                    :total="total"
                    :disabled="loading"
                    show-elevator
                    show-sizer
                    show-total
                    @update:current="setPage"
                    @update:page-size="setPageSize"
                />
            </div>
        </div>
        <UserEditModal v-model:open="editOpen" :user="current" :departments="departments" :checkin-mode="checkinMode" @saved="load" />
        <DisableUserModal v-model:open="disableOpen" :user="current" @done="load" />
        <CreateUserModal v-model:open="createOpen" :departments="departments" @created="load" />
        <ImportUserModal v-model:open="importOpen" :departments="departments" @imported="load" />
    </div>
</template>
