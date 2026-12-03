<script setup lang="ts">
/**
 * 群组设置抽屉（400 宽）
 * - 顶部：群名（群主、管理员、全员群的系统管理员可点笔改资料，交给外面 emit edit）、群组 ID、群类型
 * - 成员：按昵称、邮箱搜索；有机器人时分"群机器人""群成员"两组；群主 → 管理员 → 其他人（按加入时间），带群主 / 管理员标签
 *   打开时拉 dialog/user（并同步会话人数）；点成员打开和他的单聊并关掉抽屉
 * - 成员右侧操作（鼠标设备悬停才出现）：任命 / 罢免管理员（仅群主）、移出（规则见 members.ts）
 * - 底部"添加成员"：弹窗里选人（已在群里的不可选），部门 / 项目 / 任务群提示只加群成员
 */
import {type Component, computed, ref, watch} from 'vue'
import {LoaderCircle, LogOut, Minus, Plus, Search, SquarePen} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog as dialogBox} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {openDialogUser} from '../open'
import type {Dialog} from '../types'
import {addMembers, canAddMember, canKickMember, type GroupMember, kickMember, loadMembers, memberRole, setDeputy, sortMembers} from './members'

const {dialog} = defineProps<{
    dialog: Dialog
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    edit: []
}>()

interface MemberAction {
    icon: Component
    label: string
    run: () => void
}

const user = useUserStore()
const basic = useUserBasicStore()
const loading = ref(false)
const members = ref<GroupMember[]>([])
const keyword = ref('')

const myRole = computed(() => memberRole(dialog, user.userId))
const canEdit = computed(() => myRole.value !== 'member' || (dialog.group_type === 'all' && user.isAdmin))
const canManageDeputy = computed(() => myRole.value === 'owner')
const canAdd = computed(() => canAddMember(dialog, user.userId, user.isAdmin))

const groupType = computed(() => ({
    department: $L('部门群组'),
    project: $L('项目群组'),
    task: $L('任务群组'),
    user: $L('个人群组'),
    all: $L('全员群组'),
    okr: $L('OKR群组'),
} as Record<string, string>)[dialog.group_type ?? ''] ?? $L('未知'))

const addTip = computed(() => ({
    department: $L('此操作仅加入群成员并不会加入部门'),
    project: $L('此操作仅加入群成员并不会加入项目'),
    task: $L('此操作仅加入群成员并不会加入任务负责人'),
} as Record<string, string>)[dialog.group_type ?? ''])

function matches(item: GroupMember, key: string) {
    const info = basic.request(item.userid)
    return [info?.nickname, info?.email].some(text => text?.toLowerCase().includes(key))
}

const list = computed(() => {
    const key = keyword.value.trim().toLowerCase()
    return sortMembers(dialog, key ? members.value.filter(item => matches(item, key)) : members.value)
})
/** 有机器人时分两组，否则不带标题 */
const sections = computed(() => {
    const bots = list.value.filter(item => item.bot)
    const users = list.value.filter(item => !item.bot)
    if (bots.length === 0) {
        return [{label: '', items: users}]
    }
    return [{label: $L('群机器人'), items: bots}, {label: $L('群成员 ((*)人)', users.length), items: users}]
})

async function reload() {
    loading.value = true
    try {
        members.value = await loadMembers(dialog.id)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

watch(open, show => {
    if (show) {
        keyword.value = ''
        members.value = []
        void reload()
    }
})

let opening = false

async function chat(userid: number) {
    if (opening) {
        return
    }
    opening = true
    try {
        await openDialogUser(userid)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        opening = false
    }
}

function nameOf(userid: number) {
    const info = basic.request(userid)
    return info?.nickname || info?.email || String(userid)
}

function kick(item: GroupMember) {
    void dialogBox.confirm({
        content: $L('你确定要将【(*)】移出群组吗？', nameOf(item.userid)),
        okType: 'danger',
        onOk: async () => {
            const msg = await kickMember(dialog.id, item.userid)
            void reload()
            return msg
        },
    })
}

function deputy(item: GroupMember, value: boolean) {
    void dialogBox.confirm({
        title: value ? $L('任命群管理员') : $L('罢免群管理员'),
        content: value ? $L('确定将 (*) 任命为群管理员吗？', nameOf(item.userid)) : $L('确定要罢免该群管理员吗？'),
        okType: value ? 'primary' : 'warning',
        onOk: () => setDeputy(dialog, item.userid, value),
    })
}

function actions(item: GroupMember): MemberAction[] {
    const role = memberRole(dialog, item.userid)
    const list: MemberAction[] = []
    if (canManageDeputy.value && !item.bot && role === 'member') {
        list.push({icon: Plus, label: $L('任命群管理员'), run: () => deputy(item, true)})
    }
    if (canManageDeputy.value && role === 'deputy') {
        list.push({icon: Minus, label: $L('罢免群管理员'), run: () => deputy(item, false)})
    }
    if (canKickMember(dialog, user.userId, item.userid)) {
        list.push({icon: LogOut, label: $L('移出群组'), run: () => kick(item)})
    }
    return list
}

// —— 添加成员 ——
const addOpen = ref(false)
const addValue = ref<SelectKey[]>([])
const adding = ref(false)

function startAdd() {
    addValue.value = []
    addOpen.value = true
}

async function submitAdd() {
    const userids = addValue.value.filter((key): key is number => !isGroupKey(key))
    if (userids.length === 0) {
        toast.warning($L('请选择成员'))
        return
    }
    adding.value = true
    try {
        toast.success(await addMembers(dialog.id, userids))
        addOpen.value = false
        void reload()
    } catch (error) {
        alertApiError(error)
    } finally {
        adding.value = false
    }
}
</script>

<template>
    <DooDrawer v-model:open="open" :size="400">
        <template #title>{{ $L('群组设置') }}</template>
        <div class="flex min-h-full flex-col text-[14px] text-text">
            <dl class="px-6 *:mt-[18px] [&>dt]:text-text-4 [&>dd]:mt-0.5 [&>dd]:leading-[34px]">
                <dt>{{ $L('群名') }}</dt>
                <dd class="flex items-start gap-1.5">
                    <span class="min-w-0 py-1.5 leading-5 break-all">{{ dialog.name }}</span>
                    <button v-if="canEdit" type="button" class="flex h-8 shrink-0 cursor-pointer items-center text-text-3 pointer-fine:hover:text-text-2" :aria-label="$L('修改资料')" @click="emit('edit')">
                        <DooIcon :icon="SquarePen" />
                    </button>
                </dd>
                <dt>{{ $L('群组 ID') }}</dt>
                <dd>{{ dialog.id }}</dd>
                <dt>{{ $L('群类型') }}</dt>
                <dd>{{ groupType }}</dd>
            </dl>
            <div class="mx-6 mt-5">
                <DooInput v-model="keyword" type="search" :placeholder="$L('搜索成员')" clearable>
                    <template #prefix><DooIcon :icon="Search" /></template>
                </DooInput>
            </div>
            <ul class="mt-3 flex-1 px-3">
                <li v-if="list.length === 0" class="flex h-14 items-center justify-center text-text-3">
                    <DooIcon v-if="loading" :icon="LoaderCircle" class="animate-spin-slow" />
                    <span v-else>{{ $L('没有符合条件的数据') }}</span>
                </li>
                <template v-for="group in sections" :key="group.label">
                    <li v-if="group.label" class="px-3 py-3 text-[13px] text-text-3">{{ group.label }}</li>
                    <li
                        v-for="item in group.items"
                        :key="item.userid"
                        class="group flex h-14 cursor-pointer items-center rounded-md p-3 pointer-fine:hover:bg-fill-hover"
                        @click="chat(item.userid)"
                    >
                        <UserAvatar :userid="item.userid" :size="32" />
                        <span class="ml-2 flex min-w-0 flex-1 items-center gap-1">
                            <span v-if="memberRole(dialog, item.userid) === 'owner'" class="shrink-0 rounded-[3px] bg-primary px-1.5 text-[12px] leading-5 text-on-accent">{{ $L('群主') }}</span>
                            <span v-else-if="memberRole(dialog, item.userid) === 'deputy'" class="shrink-0 rounded-[3px] bg-info px-1.5 text-[12px] leading-5 text-on-accent">{{ $L('群管理员') }}</span>
                            <UserName :userid="item.userid" class="truncate" />
                        </span>
                        <button
                            v-for="action in actions(item)"
                            :key="action.label"
                            v-tooltip="action.label"
                            type="button"
                            class="flex h-full w-8 shrink-0 cursor-pointer items-center justify-end text-text-3 transition-all duration-200 pointer-fine:translate-x-1/2 pointer-fine:opacity-0 pointer-fine:group-hover:translate-x-0 pointer-fine:group-hover:opacity-100 pointer-fine:hover:text-text-2"
                            :aria-label="action.label"
                            @click.stop="action.run"
                        >
                            <span class="flex size-[22px] items-center justify-center rounded-full border border-border text-[14px]">
                                <DooIcon :icon="action.icon" />
                            </span>
                        </button>
                    </li>
                </template>
            </ul>
            <div v-if="canAdd" class="mx-6 my-[18px] flex justify-center">
                <DooButton type="primary" :icon="Plus" @click="startAdd">{{ $L('添加成员') }}</DooButton>
            </div>
        </div>
        <DooModal v-model:open="addOpen" :title="$L('添加群成员')">
            <DooForm>
                <DooFormItem :label="$L('新增成员')">
                    <UserSelect
                        v-model="addValue"
                        :disabled-choice="members.map(item => item.userid)"
                        :multiple-max="100"
                        show-bot
                        :title="$L('选择成员')"
                    />
                    <div v-if="addTip" class="py-[5px] leading-5.5 text-text-3">{{ addTip }}</div>
                </DooFormItem>
            </DooForm>
            <template #footer>
                <DooButton @click="addOpen = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="adding" @click="submitAdd">{{ $L('确定添加') }}</DooButton>
            </template>
        </DooModal>
    </DooDrawer>
</template>
