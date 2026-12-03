<script setup lang="ts">
/**
 * 工作流设置抽屉（1280 宽）
 * - 工作流按手风琴展开（只有一个时自动展开）；标题行是名称、各状态，改过时出现保存 / 还原（新建的没有还原），以及删除
 * - 展开后先是规则摘要（状态负责人、限制负责人、关联列表），再是配置表：左边配置项，右边每个状态一列（选状态类型、可流转到哪些状态），最后一列添加状态
 * - 状态列可以拖动排序（触屏不能拖）；列头菜单：状态设置、修改名称、删除、颜色
 * - 改动都在本地，有没保存的改动时关闭抽屉要确认
 */
import {computed, ref, watch} from 'vue'
import {ClipboardList, Ellipsis, Pencil, Plus, RotateCw, Settings, Trash2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {DEFAULT_SWATCH} from '@/task/colors'
import {flowTone} from '@/task/flow-tone'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {useColumnStore} from '../columns'
import {COLUMN_COLORS} from '../panel/board'
import FlowStateSettingModal from './FlowStateSettingModal.vue'
import {addState, defaultWorkflow, deleteWorkflow, flowRules, loadWorkflows, randomId, removeState, saveWorkflow, snapshot, sortTurns, STATUS_KEYS, type FlowState, type Workflow} from './workflow'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const columnStore = useColumnStore()
const touch = useTouch()
const list = ref<Workflow[]>([])
/** 每个工作流加载 / 保存时的状态快照 */
const saved = ref(new Map<number, string>())
const expanded = ref<number | ''>('')
const loading = ref(0)
const setting = ref<FlowState | null>(null)
const settingShow = ref(false)

const columnNames = computed(() => new Map(columnStore.ofProject(projectId).map(column => [column.id, column.name])))
const rulesOf = computed(() => new Map(list.value.map(flow => [flow.id, flowRules(flow.project_flow_item, columnNames.value)])))
const dirty = (flow: Workflow) => saved.value.get(flow.id) !== snapshot(flow.project_flow_item)
const toneStyle = (item: Pick<FlowState, 'status' | 'color'>) => ({'--flow-tone': flowTone(item.status, item.color)})
const marked = (item: FlowState) => item.userids.length > 0 || item.columnid > 0

const STATUS_ROWS = [
    {title: '开始状态', subtitle: '新建任务默认状态'},
    {title: '进行中', subtitle: '可设置多个状态为进行中'},
    {title: '验收/测试', subtitle: '只能设置单个状态为验收/测试'},
    {title: '结束状态', subtitle: '该状态下任务自动标记完成'},
]

function remember(flow: Workflow) {
    saved.value.set(flow.id, snapshot(flow.project_flow_item))
}

async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    loading.value++
    try {
        return await action()
    } catch (error) {
        alertApiError(error)
        return undefined
    } finally {
        loading.value--
    }
}

async function reload() {
    const data = await run(() => loadWorkflows(projectId))
    if (data) {
        saved.value = new Map()
        data.forEach(remember)
        list.value = data
        expanded.value = data.length === 1 ? data[0]!.id : ''
    }
}

watch(open, show => {
    if (show) {
        list.value = []
        void reload()
    }
})

function beforeClose(): boolean | Promise<boolean> {
    if (!list.value.some(dirty)) {
        return true
    }
    return dialog.confirm({
        okType: 'danger',
        content: $L('设置尚未保存，是否放弃修改？'),
        okText: $L('放弃'),
    })
}

function onCreate() {
    const flow = defaultWorkflow(randomId(1000, 10000))
    list.value.push(flow)
    expanded.value = flow.id
}

async function onSave(flow: Workflow) {
    const result = await run(() => saveWorkflow(projectId, flow))
    if (!result) {
        return
    }
    toast.success(result.msg)
    remember(result.data)
    const index = list.value.indexOf(flow)
    list.value.splice(index > -1 ? index : list.value.length, index > -1 ? 1 : 0, result.data)
    expanded.value = result.data.id
}

function onRestore(flow: Workflow) {
    flow.project_flow_item = JSON.parse(saved.value.get(flow.id) ?? '[]') as FlowState[]
}

function onDelete(flow: Workflow) {
    void dialog.confirm({
        okType: 'danger',
        title: $L('删除工作流'),
        content: $L('你确定要删除工作流吗？'),
        onOk: async () => {
            if (flow.id > 0) {
                toast.success(await deleteWorkflow(projectId))
            }
            list.value = list.value.filter(item => item !== flow)
        },
    })
}

function onAdd(flow: Workflow) {
    void dialog.input({
        title: $L('添加状态'),
        placeholder: $L('请输入状态名称'),
        onOk: name => {
            if (!name) {
                return $L('请输入状态名称')
            }
            addState(flow.project_flow_item, name, randomId(100000, 999999))
        },
    })
}

function onRename(item: FlowState) {
    void dialog.input({
        title: $L('修改名称'),
        value: item.name,
        placeholder: $L('请输入流程名称'),
        onOk: name => {
            if (!name) {
                return $L('请输入流程名称')
            }
            item.name = name
        },
    })
}

function toggleTurn(item: FlowState, id: number, checked: boolean) {
    item.turns = sortTurns(checked ? [...item.turns, id] : item.turns.filter(turn => turn !== id))
}

function stateMenu(item: FlowState): DropdownOption[] {
    return [
        ...item.userids.length > 0 ? [{label: '', command: 'users'}] : [],
        {label: $L('状态设置'), icon: Settings, command: 'setting'},
        {label: $L('修改名称'), icon: Pencil, command: 'name'},
        {label: $L('删除'), icon: Trash2, command: 'remove', danger: true},
        ...COLUMN_COLORS.map((color, index) => ({
            label: $L(color.name),
            color: color.color || DEFAULT_SWATCH,
            command: `color:${color.color}`,
            checked: color.color === (item.color || ''),
            divided: index === 0,
        })),
    ]
}

function onStateCommand(flow: Workflow, item: FlowState, command: string) {
    if (command === 'users' || command === 'setting') {
        setting.value = item
        settingShow.value = true
    } else if (command === 'name') {
        onRename(item)
    } else if (command === 'remove') {
        removeState(flow.project_flow_item, item.id)
    } else if (command.startsWith('color:')) {
        item.color = command.slice('color:'.length)
    }
}

// 状态列拖动排序（触屏不能拖）
const dragDisabled = computed(() => isApp || touch.value)
const sortableRef = useSortable({draggable: '[data-state-id]', disabled: () => dragDisabled.value})
</script>

<template>
    <DooDrawer v-model:open="open" :size="1280" :before-close="beforeClose">
        <div class="absolute inset-0 flex flex-col">
            <div class="flex items-center px-5 pt-5 pb-6 text-[20px] leading-none font-medium text-text">
                {{ $L('工作流设置') }}
                <span class="mt-0.5 ml-1 flex size-3.5 items-center text-[14px]">
                    <DooSpin v-if="loading > 0" />
                    <DooIcon v-else :icon="RotateCw" class="ml-[3px] cursor-pointer" @click="reload" />
                </span>
            </div>
            <div v-if="list.length > 0" class="mb-5 min-h-0 flex-1 overflow-auto px-5">
                <DooCollapse v-model="expanded" accordion class="min-w-[700px]">
                    <DooCollapseItem v-for="flow in list" :key="flow.id" :name="flow.id">
                        <template #title>
                            <div class="flex min-w-0 flex-1 items-center">
                                <div class="mr-6 shrink-0">{{ flow.name }}</div>
                                <div class="flex min-w-0 flex-1 items-center overflow-hidden">
                                    <div
                                        v-for="item in flow.project_flow_item"
                                        :key="item.id"
                                        class="mr-2 h-6 shrink-0 rounded-[3px] border border-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] px-2 text-[12px] leading-[22px] text-(--flow-tone)"
                                        :style="toneStyle(item)"
                                    >
                                        {{ item.name }}
                                    </div>
                                </div>
                                <div class="mx-2 flex shrink-0 items-center gap-2" @click.stop>
                                    <template v-if="dirty(flow)">
                                        <DooButton type="primary" size="small" :loading="loading > 0" @click="onSave(flow)">{{ $L('保存') }}</DooButton>
                                        <DooButton v-if="flow.id > 0" type="primary" plain size="small" :disabled="loading > 0" @click="onRestore(flow)">{{ $L('还原') }}</DooButton>
                                    </template>
                                    <DooButton type="danger" plain :disabled="loading > 0" @click="onDelete(flow)">{{ $L('删除') }}</DooButton>
                                </div>
                            </div>
                        </template>
                        <div v-if="rulesOf.get(flow.id)?.length" class="mb-3 rounded bg-fill px-5 py-3">
                            <div class="mb-2 flex items-center text-[13px] font-medium text-text">
                                <DooIcon :icon="ClipboardList" class="mr-1 text-[16px] text-info" />
                                <span>{{ $L('工作流规则') }}</span>
                            </div>
                            <div class="flex flex-col gap-2">
                                <div v-for="(rule, index) in rulesOf.get(flow.id)" :key="index" class="flex flex-wrap items-center gap-1 text-[13px] leading-6 text-text-2">
                                    <template v-if="rule.type === 'owner'">
                                        <span>{{ $L('流转到') }}</span>
                                        <span class="shrink-0 rounded-[3px] bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] px-2 py-0.5 text-[12px] leading-5 text-(--flow-tone)" :style="toneStyle({status: rule.state.status})">{{ rule.state.name }}</span>
                                        <span>{{ rule.state.usertype === 'add' ? $L('时添加') : $L('时改变任务负责人为') }}</span>
                                        <span v-for="userid in rule.state.userids" :key="userid" class="mx-0.5 inline-flex items-center gap-1">
                                            <UserAvatar :userid="userid" :size="20" />
                                            <UserName :userid="userid" />
                                        </span>
                                        <span v-if="rule.state.usertype === 'add'">{{ $L('至任务负责人') }}</span>
                                        <span v-else-if="rule.state.usertype === 'merge'">{{ $L('（并保留操作人），原负责人移至协助人员') }}</span>
                                        <span v-else>{{ $L('，原负责人移至协助人员') }}</span>
                                    </template>
                                    <template v-else-if="rule.type === 'limit'">
                                        <span class="shrink-0 rounded-[3px] bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] px-2 py-0.5 text-[12px] leading-5 text-(--flow-tone)" :style="toneStyle({status: rule.state.status})">{{ rule.state.name }}</span>
                                        <span>{{ $L('仅限任务负责人和项目管理员修改状态') }}</span>
                                    </template>
                                    <template v-else>
                                        <span>{{ $L('流转到') }}</span>
                                        <span class="shrink-0 rounded-[3px] bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] px-2 py-0.5 text-[12px] leading-5 text-(--flow-tone)" :style="toneStyle({status: rule.state.status})">{{ rule.state.name }}</span>
                                        <span>{{ $L('时自动将任务移动至列表') }}</span>
                                        <span class="rounded-[3px] bg-info-soft px-2 py-0.5 text-[12px] leading-5 text-info">{{ rule.column }}</span>
                                    </template>
                                </div>
                            </div>
                        </div>
                        <div class="flex w-full rounded shadow-sm">
                            <!-- 左边配置项 -->
                            <div class="relative w-[246px] shrink-0 py-4 after:absolute after:inset-y-0 after:right-0 after:z-1 after:border-r after:border-separator">
                                <div class="h-[58px] px-5 text-[16px] leading-[58px] font-bold">{{ $L('配置项') }}</div>
                                <div class="py-3">
                                    <div class="h-10 px-5 leading-10 text-text-3">{{ $L('设置状态为') }}</div>
                                    <div v-for="row in STATUS_ROWS" :key="row.title" class="flex h-[58px] flex-col justify-center px-5">
                                        <div class="truncate font-bold">{{ $L(row.title) }}</div>
                                        <div class="mt-0.5 truncate text-[12px] text-text-3">{{ $L(row.subtitle) }}</div>
                                    </div>
                                </div>
                                <div class="relative py-3 before:absolute before:inset-x-0 before:top-0 before:z-1 before:border-t before:border-separator">
                                    <div class="h-10 px-5 leading-10 text-text-3">{{ $L('可流转到') }}</div>
                                    <div v-for="item in flow.project_flow_item" :key="item.id" class="flex h-[58px] items-center px-5">
                                        <span class="truncate">{{ item.name }}</span>
                                    </div>
                                </div>
                            </div>
                            <!-- 右边每个状态一列 -->
                            <div class="flex grow overflow-x-auto py-4">
                                <div :ref="sortableRef(flow.project_flow_item)" class="flex">
                                    <div
                                        v-for="item in flow.project_flow_item"
                                        :key="item.id"
                                        :data-state-id="item.id"
                                        class="group/state relative mr-4 mb-4 w-[210px] shrink-0 rounded border border-[color-mix(in_srgb,var(--flow-tone)_20%,transparent)] first:ml-5 hover:border-[color-mix(in_srgb,var(--flow-tone)_70%,transparent)] [&_button[data-state=checked]]:border-(--flow-tone) [&_button[data-state=checked]]:bg-(--flow-tone)"
                                        :style="toneStyle(item)"
                                    >
                                        <div class="flex h-[58px] items-center p-2" :class="!dragDisabled && 'cursor-move'">
                                            <div class="relative inline-flex h-9 w-[200px] max-w-full items-center justify-center rounded bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] px-8 text-[14px] leading-8 text-(--flow-tone) hover:font-bold">
                                                <div class="truncate">{{ item.name }}</div>
                                                <DooDropdown :items="stateMenu(item)" :max-height="400" @command="command => onStateCommand(flow, item, String(command))">
                                                    <span
                                                        class="absolute inset-y-0 right-0 flex w-[38px] cursor-pointer items-center justify-center text-[18px] font-normal transition-[opacity,transform] duration-300 group-hover/state:opacity-100 hover:scale-110"
                                                        :class="marked(item) ? 'opacity-100' : 'opacity-20'"
                                                    >
                                                        <DooBadge :dot="marked(item)"><DooIcon :icon="Ellipsis" /></DooBadge>
                                                    </span>
                                                    <template #item="{item: entry}">
                                                        <div v-if="entry.command === 'users'" class="flex min-w-0 flex-1 overflow-auto">
                                                            <span v-for="userid in item.userids" :key="userid" class="-mr-[5px] inline-flex shrink-0 items-center gap-1.5">
                                                                <UserAvatar :userid="userid" :size="28" />
                                                                <UserName v-if="item.userids.length === 1" :userid="userid" />
                                                            </span>
                                                        </div>
                                                        <template v-else-if="entry.command === 'setting' && marked(item)">
                                                            <DooIcon :icon="Settings" class="text-[16px] text-text-2" />
                                                            <span class="min-w-0 flex-1"><DooBadge dot>{{ entry.label }}</DooBadge></span>
                                                        </template>
                                                    </template>
                                                </DooDropdown>
                                            </div>
                                        </div>
                                        <div class="py-3">
                                            <div class="h-10" />
                                            <div v-for="status in STATUS_KEYS" :key="status" class="flex h-[58px] items-center justify-center">
                                                <DooRadioGroup v-model="item.status"><DooRadio :value="status" /></DooRadioGroup>
                                            </div>
                                        </div>
                                        <div class="py-3">
                                            <div class="h-10" />
                                            <div v-for="target in flow.project_flow_item" :key="target.id" class="flex h-[58px] items-center justify-center">
                                                <DooCheckbox
                                                    :model-value="item.turns.includes(target.id)"
                                                    :disabled="target.id === item.id"
                                                    @update:model-value="checked => toggleTurn(item, target.id, !!checked)"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                    <div class="mr-4 mb-4 flex w-[210px] shrink-0 cursor-pointer flex-col items-center justify-center rounded border border-dashed border-border text-text-3 first:ml-5 hover:border-border-hover" @click="onAdd(flow)">
                                        {{ $L('添加状态') }}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </DooCollapseItem>
                </DooCollapse>
            </div>
            <div v-else-if="loading === 0" class="flex flex-1 flex-col items-center justify-center p-5 text-text-2">
                {{ $L('当前项目还没有创建工作流') }}
                <DooButton class="mt-[18px]" type="primary" :icon="Plus" @click="onCreate">{{ $L('创建工作流') }}</DooButton>
            </div>
        </div>
        <FlowStateSettingModal v-model:open="settingShow" :state="setting" :project-id="projectId" @submit="patch => setting && Object.assign(setting, patch)" />
    </DooDrawer>
</template>
