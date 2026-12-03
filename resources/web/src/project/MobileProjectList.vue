<script setup lang="ts">
/**
 * 移动端项目列表（竖屏 /manage/project/all）：大标题 + 搜索 + 通栏项目列表（分隔线从文字处开始）+ 末尾「新建项目」，页面整体滚动
 * - 负责人视角可用时标题右侧有设置按钮（开启时高亮并显示部门数），开启后列表分「我的项目 / 负责人视角」
 * - 每行：名称、只读标记、置顶、我的未完成数 / 单行描述；有任务时右侧小进度环，点开看进度明细
 * - 一个项目都没有（且没搜索、没分 Tab）时显示缺省态，引导创建项目
 * - 长按：置顶、项目讨论、调整排序（无搜索、非置顶、未分 Tab 时）；排序模式下按住手柄拖动，松手保存
 * - 有搜索词时本地过滤，同时 600ms 防抖调后端按名称搜索；输入调试口令开关 vConsole
 * - 页面滚动收起长按菜单
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {watchDebounced} from '@vueuse/core'
import Sortable from 'sortablejs'
import {Check, Layers, Plus, Search, Users} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import {hideKeyboard, setKeyboardAvoid} from '@/platform/keyboard'
import {vconsoleCommand} from '@/platform/vconsole'
import {runCommand} from '@/shell/commands'
import LargeHeader from '@/shell/mobile/LargeHeader.vue'
import {dialog} from '@/ui/dialog'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {useCloseMenuOnScroll, type DropdownOption} from '@/ui/dropdown'
import {createLongPress} from '@/ui/long-press'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import {filterProjects, sortProjects} from './list'
import {useOwnerViewStore} from './owner-view'
import {useOwnerTabs} from './owner-tabs'
import OwnerTabs from './OwnerTabs.vue'
import {useProjectStore, type Project} from './store'

const SEARCH_DELAY = 600

const store = useProjectStore()
const ownerView = useOwnerViewStore()
const list = useTemplateRef<HTMLElement>('list')
const menu = useTemplateRef<InstanceType<typeof DooDropdown>>('menu')

const keyword = ref('')
const searching = ref(false)
const sorting = ref(false)
const operateId = ref(0)
const operateOpen = ref(false)

const {tab, visible: tabsVisible, tabs, projects} = useOwnerTabs(() => sortProjects(filterProjects(store.projects, keyword.value)))

const operateItem = computed(() => store.projects.find(({id}) => id === operateId.value))
const sortable = computed(() => sorting.value && !keyword.value && !tabsVisible.value)

const operateMenu = computed<DropdownOption[]>(() => {
    const item = operateItem.value
    const items: DropdownOption[] = [
        {label: item?.top_at ? $L('取消置顶') : $L('置顶该项目'), command: 'top'},
        {label: $L('项目讨论'), command: 'chat'},
    ]
    if (!keyword.value && !item?.top_at && !tabsVisible.value) {
        items.push({label: sorting.value ? $L('退出排序') : $L('调整排序'), command: 'sort'})
    }
    return items
})

usePageTitle(() => $L('项目'))

function myRemaining(item: Project): number {
    return (item.task_my_num ?? 0) - (item.task_my_complete ?? 0)
}

function open(item: Project) {
    if (!operateOpen.value) {
        goForward({name: 'manage-project', params: {projectId: item.id}})
    }
}

function showPercent(item: Project) {
    if (operateOpen.value) {
        return
    }
    void dialog.info({
        title: `${item.name} ${$L('项目进度')}`,
        content: [
            `<b>${$L('总进度')}</b>`,
            `${$L('总数量')}: ${item.task_num ?? 0}`,
            `${$L('已完成')}: ${item.task_complete ?? 0}`,
            '',
            `<b>${$L('我的任务')}</b>`,
            `${$L('总数量')}: ${item.task_my_num ?? 0}`,
            `${$L('已完成')}: ${item.task_my_complete ?? 0}`,
        ].join('<br>'),
    })
}

const press = createLongPress((point, target) => {
    const id = Number((target as HTMLElement).dataset['id'])
    if (id > 0) {
        operateId.value = id
        const {top, height} = target.getBoundingClientRect()
        menu.value?.openAt({x: point.x, y: top, height})
    }
})

async function onOperate(command: DropdownOption['command']) {
    const item = operateItem.value
    if (!item) {
        return
    }
    if (command === 'sort') {
        sorting.value = !sorting.value
    } else if (command === 'chat') {
        if (item.dialog_id) {
            runCommand('dialog.open', item.dialog_id)
        }
    } else {
        await store.top(item.id).catch(alertApiError)
    }
}

/** 手指按到列表时收起键盘 */
function blurInput() {
    const focused = document.activeElement
    if (focused instanceof HTMLElement) {
        focused.blur()
    }
}

watch(keyword, value => {
    if (vconsoleCommand(value)) {
        keyword.value = ''
    }
})

watchDebounced(keyword, async value => {
    if (!value) {
        return
    }
    searching.value = true
    try {
        await store.load({keys: {name: value}})
    } catch {
        // 搜索补全失败不提示，本地过滤结果照常显示
    } finally {
        searching.value = false
    }
}, {debounce: SEARCH_DELAY})

let sorter: Sortable | undefined
/** 拖动开始时元素后面的节点（含 Vue 的占位文本节点），松手后放回原处，顺序交给数据驱动 */
let dragNext: Node | null = null

onMounted(() => {
    sorter = Sortable.create(list.value!, {
        animation: 150,
        draggable: 'li[data-sortable]',
        handle: '[data-drag-handle]',
        disabled: !sortable.value,
        onStart: ({item}) => {
            dragNext = item.nextSibling
        },
        onEnd: ({item, from, oldIndex, newIndex}) => {
            const ids = [...from.querySelectorAll<HTMLElement>('li[data-sortable]')].map(el => Number(el.dataset['id']))
            from.insertBefore(item, dragNext)
            dragNext = null
            if (oldIndex === newIndex) {
                return
            }
            store.sort(ids).then(msg => toast.success(msg), alertApiError)
        },
    })
})

watch(sortable, value => sorter?.option('disabled', !value))

useCloseMenuOnScroll(() => list.value, () => operateOpen.value, () => menu.value?.close())

onBeforeUnmount(() => sorter?.destroy())
</script>

<template>
    <div class="flex min-h-full w-full flex-col bg-mobile-page [--mobile-header-bg:var(--color-mobile-page)]">
        <LargeHeader :title="$L('项目')">
            <template v-if="ownerView.available" #right>
                <button
                    type="button"
                    class="relative flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-fill text-[18px]"
                    :class="ownerView.enabled ? 'text-primary' : 'text-text-2'"
                    :aria-label="$L('负责人视角')"
                    @click="runCommand('project.ownerView')"
                >
                    <DooIcon :icon="Users" />
                    <em
                        v-if="ownerView.enabled"
                        class="absolute -top-[5px] -right-[5px] h-4 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 text-on-accent not-italic shadow-[0_0_0_2px_var(--color-mobile-page)]"
                    >{{ ownerView.ids.length }}</em>
                </button>
            </template>
            <form class="px-4 pt-3" action="javascript:void(0)" @submit.prevent="hideKeyboard">
                <div class="flex h-9 items-center overflow-hidden rounded-[10px] bg-fill px-1.5">
                    <div class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[16px] text-text-3">
                        <DooSpin v-if="store.loading" class="*:text-[14px]" />
                        <DooIcon v-else :icon="Search" />
                    </div>
                    <DooInput
                        v-model="keyword"
                        class="flex-1 px-2"
                        type="search"
                        plain
                        clearable
                        :placeholder="store.loading ? $L('更新中...') : $L('搜索')"
                        @focus="setKeyboardAvoid(false)"
                        @blur="setKeyboardAvoid(true)"
                    />
                </div>
            </form>
            <OwnerTabs v-if="tabsVisible" v-model="tab" :tabs="tabs" mobile />
        </LargeHeader>
        <ul ref="list" class="mt-2" @touchstart.passive="blurInput">
            <li
                v-for="item in projects"
                :key="item.id"
                class="group/row relative flex min-h-[70px] list-none items-center pl-4 active:bg-fill-pressed"
                :data-id="item.id"
                :data-sortable="item.top_at ? undefined : ''"
                @click="open(item)"
                @contextmenu.prevent
                @pointerdown="press.down"
                @pointermove="press.cancel"
                @pointerup="press.cancel"
                @pointercancel="press.cancel"
            >
                <div v-if="operateOpen && operateId === item.id" class="pointer-events-none absolute inset-0 bg-fill-pressed" />
                <div class="relative flex min-w-0 flex-1 items-center gap-3 self-stretch py-3 pr-4 group-not-first/row:before:absolute group-not-first/row:before:inset-x-0 group-not-first/row:before:top-0 group-not-first/row:before:h-px group-not-first/row:before:origin-top group-not-first/row:before:scale-y-50 group-not-first/row:before:bg-fill-pressed">
                    <div class="flex min-w-0 flex-1 flex-col justify-center">
                        <div class="flex items-center gap-1.5">
                            <span class="min-w-0 truncate text-[15px] leading-[21px] text-text">{{ item.name }}</span>
                            <UserAvatar v-if="item.department_readonly && item.personal" class="shrink-0" :userid="item.userid ?? 0" :size="18" />
                            <span
                                v-else-if="item.department_readonly"
                                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-group-department p-[3px] text-on-accent"
                            ><DooIcon :icon="Users" /></span>
                            <svg v-if="item.top_at" class="size-3.5 shrink-0 fill-primary" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                <path d="M20.7,8.1c-1.5-1.5-4.4-4.4-4.4-4.4c-1.2-1.2-2.5-1.4-3.4-0.7c-0.5,0.4-0.7,0.9-0.8,1.4c-0.1,0.5-0.4,1-0.8,1.3l-0.1,0.1c-2,1.5-4.3,2.8-6.8,3.2C3.9,9.2,3.3,9.5,3,10c-0.6,0.9-0.4,2.1,0.3,2.9l3.4,3.4c0,0,0,0,0,0l-3.1,3.1c-0.3,0.3-0.3,0.8,0,1.1c0.1,0.1,0.3,0.2,0.5,0.2c0.2,0,0.4-0.1,0.5-0.2l3.1-3.1c0,0,0,0,0,0l2.9,2.9c1.3,1.3,2.5,1.5,3.4,0.9c0.4-0.3,0.7-0.7,0.9-1.2c0.6-2.3,1.4-4.6,2.8-6.5l0.5-0.7c0.3-0.4,0.8-0.8,1.3-0.8c0.5-0.1,1.1-0.3,1.4-0.8C21.7,10.2,21.5,8.9,20.7,8.1z" />
                            </svg>
                            <span
                                v-if="myRemaining(item) > 0"
                                class="h-[18px] min-w-[18px] shrink-0 rounded-full bg-danger-soft px-[6px] text-center text-[11.5px] leading-[18px] font-semibold whitespace-nowrap text-danger-text tabular-nums"
                            >{{ myRemaining(item) }}</span>
                        </div>
                        <div v-if="item.desc" class="mt-1 truncate text-[13px] leading-[18px] text-text-3">{{ item.desc }}</div>
                    </div>
                    <div v-if="(item.task_num ?? 0) > 0" class="-my-2 -mr-2 flex shrink-0 items-center p-2" @click.stop="showPercent(item)">
                        <DooProgressCircle
                            class="font-semibold [&>div]:text-[10px]"
                            :class="item.task_percent === 100 && '[&_circle:last-child]:stroke-transparent'"
                            :percent="item.task_percent ?? 0"
                            :size="36"
                            :stroke-width="3"
                        >
                            <DooIcon v-if="item.task_percent === 100" :icon="Check" class="text-[18px]" />
                        </DooProgressCircle>
                    </div>
                    <div
                        v-show="sortable && !item.top_at"
                        data-drag-handle
                        class="-mr-3 flex h-11 w-[52px] shrink-0 items-center justify-center"
                        @click.stop="toast.info($L('请按住图标进行拖动排序'))"
                    >
                        <svg class="pointer-events-none size-5 fill-none stroke-current stroke-2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">
                            <path d="M3 12h18" /><path d="M3 18h18" /><path d="M3 6h18" />
                        </svg>
                    </div>
                </div>
            </li>
            <template v-if="projects.length === 0">
                <li v-if="searching || ownerView.refreshing" class="flex justify-center p-6"><DooSpin /></li>
                <li v-else-if="keyword || tabsVisible" class="p-6 text-center leading-[22px]">
                    {{ keyword ? $L('没有任何与"(*)"相关的结果', keyword) : $L('没有任何项目') }}
                </li>
                <li v-else class="flex list-none flex-col items-center px-10 pt-20 pb-10 text-center">
                    <span class="flex size-16 items-center justify-center rounded-[20px] bg-success-soft text-[30px] text-success-text"><DooIcon :icon="Layers" /></span>
                    <strong class="mt-4 text-[17px] font-semibold text-text">{{ $L('没有任何项目') }}</strong>
                    <span class="mt-1.5 text-[13.5px] leading-[1.55] text-text-3">{{ $L('已有团队？请同事把你加入项目即可') }}</span>
                    <DooButton class="mt-5 min-w-28" type="primary" :icon="Plus" @click="runCommand('project.add')">{{ $L('创建项目') }}</DooButton>
                </li>
            </template>
        </ul>
        <button
            v-if="projects.length > 0 && !keyword"
            type="button"
            class="mb-4 flex cursor-pointer items-center gap-2 px-4 py-4 text-[15px] text-primary"
            @click="runCommand('project.add')"
        >
            <DooIcon :icon="Plus" class="text-[17px]" />{{ $L('新建项目') }}
        </button>
        <DooDropdown
            ref="menu"
            v-model:open="operateOpen"
            trigger="manual"
            placement="top"
            :items="operateMenu"
            @command="onOperate"
        />
    </div>
</template>
