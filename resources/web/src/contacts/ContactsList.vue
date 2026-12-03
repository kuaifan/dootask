<script setup lang="ts">
/**
 * 消息页的通讯录：按字母或按部门分组的联系人
 * - 横屏：在自己的滚动区里；竖屏：随页面滚动，分组标题吸顶在小标题条下方
 * - 分组标题与成员平级吸顶，后一个标题滚上来时盖住前一个；部门标题点击展开 / 收起，按层级缩进
 * - 点人打开单聊（打开期间右侧转圈）；右键 / 长按：发送消息、发起会议、创建群组、查看详情（搜索时不弹）
 * - 按字母时列表快到底自动续页；底部显示人数
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useIntersectionObserver} from '@vueuse/core'
import {ChevronRight, MessagesSquare, TextAlignStart, Users, Video} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {openDialogUser} from '@/dialog/open'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {useCloseMenuOnScroll, type DropdownOption} from '@/ui/dropdown'
import {createLongPress} from '@/ui/long-press'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import {contactsViewMode, useContacts} from './data'
import type {ContactGroup} from './groups'

const {keyword, active} = defineProps<{
    keyword: string
    /** 通讯录正在显示（进入时加载 / 增量更新） */
    active: boolean
}>()

const emit = defineEmits<{
    /** 正在加载（搜索框显示转圈） */
    loading: [value: boolean]
}>()

/** 部门每深一级多缩进多少 */
const INDENT_STEP = 14
const INDENT_BASE = 24

const userStore = useUserStore()
const {key, groups, loading, count, load, loadMore, stop, toggleDepartment} = useContacts(() => keyword)
const end = useTemplateRef<HTMLElement>('end')
const menu = useTemplateRef<InstanceType<typeof DooDropdown>>('menu')

const opening = ref(new Set<number>())
const operateId = ref(0)
const operateOpen = ref(false)

watch(loading, value => emit('loading', value), {immediate: true})

watch([() => active, contactsViewMode], ([value]) => {
    if (value) {
        void load()
    } else {
        stop()
    }
}, {immediate: true})

// 列表末尾进入视野（或加载完仍在视野里）就续下一页
const endVisible = ref(false)
useIntersectionObserver(end, ([entry]) => {
    endVisible.value = !!entry?.isIntersecting
}, {rootMargin: '0px 0px 10px 0px'})
watch([endVisible, loading], ([visible]) => {
    if (visible) {
        loadMore()
    }
})

function indent(group: ContactGroup): string {
    return `${INDENT_BASE + (group.department?.level ?? 0) * INDENT_STEP}px`
}

async function open(userid: number) {
    if (operateOpen.value || opening.value.has(userid)) {
        return
    }
    opening.value.add(userid)
    try {
        await openDialogUser(userid)
    } catch (error) {
        alertApiError(error)
    } finally {
        opening.value.delete(userid)
    }
}

const operateMenu = computed<DropdownOption[]>(() => [
    {label: $L('发送消息'), icon: MessagesSquare, command: 'msg'},
    {label: $L('发起会议'), icon: Video, command: 'meeting'},
    {label: $L('创建群组'), icon: Users, command: 'group'},
    {label: $L('查看详情'), icon: TextAlignStart, command: 'detail'},
])

function onOperate(command: DropdownOption['command']) {
    const userid = operateId.value
    const me = userStore.userId
    const userids = userid === me ? [me] : [me, userid]
    if (command === 'msg') {
        void open(userid)
    } else if (command === 'meeting') {
        runCommand('meeting.create', {userids})
    } else if (command === 'group') {
        runCommand('group.create', userids)
    } else if (command === 'detail') {
        runCommand('user.open', userid)
    }
}

function openMenu(userid: number, x: number, element: Element) {
    if (key.value || !userid) {
        return
    }
    operateId.value = userid
    const {top, height} = element.getBoundingClientRect()
    menu.value?.openAt({x, y: top, height})
}

/** 按下的是不是手指：触屏长按也会发 contextmenu（安卓），交给长按计时处理 */
let pointerType = ''

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    press.down(event)
}

function onContextMenu(userid: number, event: MouseEvent) {
    event.preventDefault()
    if (pointerType !== 'touch') {
        openMenu(userid, event.clientX, event.currentTarget as Element)
    }
}

const press = createLongPress((point, target) => {
    openMenu(Number((target as HTMLElement).dataset['id']), point.x, target)
})

// 菜单按弹出时的位置摆放，列表一滚动就收起
useCloseMenuOnScroll(() => end.value, () => operateOpen.value, () => menu.value?.close())

const LABEL = 'sticky z-3 my-1.5 mr-0.5 flex h-[34px] list-none items-center pl-[calc(var(--indent)+4px)] after:absolute after:right-0 after:bottom-0 after:left-(--indent) after:h-px after:origin-bottom after:scale-y-50 after:bg-separator'
</script>

<template>
    <component
        :is="windowState.portrait ? 'div' : 'DooScrollbar'"
        :class="windowState.portrait ? 'bg-mobile-page' : 'min-h-0'"
    >
        <ul v-if="groups.length > 0">
            <template v-for="group in groups" :key="group.key">
                <li
                    :class="[LABEL, windowState.portrait ? 'top-[calc(var(--safe-top)+43px)] bg-mobile-page' : 'top-0 bg-surface', {'cursor-pointer select-none': group.department}]"
                    :style="{'--indent': indent(group)}"
                    @click="group.department && toggleDepartment(group.department.id)"
                >
                    <template v-if="group.department">
                        <DooIcon
                            :icon="ChevronRight"
                            class="mr-1.5 shrink-0 text-[12px] text-text-3 transition-transform duration-200"
                            :class="{'rotate-90': group.expanded}"
                        />
                        <span class="min-w-0 flex-1 truncate">{{ group.title }}</span>
                        <span class="ml-2 shrink-0 pr-2 text-[12px] text-text-3">{{ group.department.total_count }}</span>
                    </template>
                    <template v-else>{{ group.title }}</template>
                </li>
                <li class="list-none" :style="{marginLeft: indent(group)}">
                    <ul>
                        <li v-if="group.loading && group.list.length === 0" class="flex h-10 list-none items-center justify-center">
                            <DooSpin />
                        </li>
                        <li
                            v-for="user in group.list"
                            :key="user.userid"
                            :data-id="user.userid"
                            class="relative flex cursor-pointer list-none items-center"
                            :class="[
                                windowState.portrait ? 'h-[58px]' : 'h-[52px]',
                                {'isolate before:pointer-events-none before:absolute before:inset-y-0 before:right-0 before:-left-6 before:-z-1 before:bg-fill-pressed': operateOpen && operateId === user.userid},
                            ]"
                            @click="open(user.userid)"
                            @contextmenu="onContextMenu(user.userid, $event)"
                            @pointerdown="onPointerDown"
                            @pointermove="press.cancel"
                            @pointerup="press.cancel"
                            @pointercancel="press.cancel"
                        >
                            <UserAvatar :userid="user.userid" :size="windowState.portrait ? 36 : 30" class="shrink-0" />
                            <div class="flex w-0 flex-1 flex-wrap items-center justify-between pl-3" :class="windowState.portrait ? 'text-[15px]' : 'text-[14px]'">
                                <span class="truncate pr-3 text-text">{{ user.nickname }}</span>
                                <span v-if="user.tags?.length" class="truncate pr-3 text-text-3" :class="windowState.portrait ? 'text-[13px]' : 'text-[12px]'">{{ user.tags.join(', ') }}</span>
                            </div>
                            <DooSpin v-if="opening.has(user.userid)" class="mr-3 shrink-0" />
                        </li>
                    </ul>
                </li>
            </template>
            <li class="flex list-none items-center justify-center" :class="windowState.portrait ? 'h-[58px]' : 'h-[52px]'">
                {{ key ? $L('搜索到(*)位联系人', count) : $L('共(*)位联系人', count) }}
            </li>
        </ul>
        <div v-else-if="!loading" class="p-6 text-center leading-[22px] text-text-3">
            {{ key ? $L('没有任何与"(*)"相关的结果', key) : $L('没有任何联系人') }}
        </div>
        <div ref="end" class="h-px" />
        <DooDropdown
            ref="menu"
            v-model:open="operateOpen"
            trigger="manual"
            :placement="windowState.portrait ? 'top' : 'bottom'"
            :items="operateMenu"
            @command="onOperate"
        />
    </component>
</template>
