<script setup lang="ts">
/**
 * 个性标签管理（个人设置、用户资料卡、团队管理的编辑用户共用）
 * - 顶部添加框（最多 20 字，回车添加）；标签云显示名称和认可数，点名称选中、再点取消，点认可数直接认可 / 取消
 * - 选中后底部栏：创建人、认可、编辑（can_edit，行内改名）、删除（can_delete，先确认）
 * - 每次变化把前 10 个和总数写回扩展资料缓存，并通过 updated 通知调用方
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Pencil, Tags, ThumbsUp, Trash2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {changeUserTag, fetchUserTags, type UserTag, type UserTagList, useUserExtraStore} from './extra'

const {userid} = defineProps<{userid: number}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    updated: [tags: UserTagList]
}>()

const MAX_LENGTH = 20

const extras = useUserExtraStore()
const editInput = useTemplateRef<HTMLInputElement>('editInput')
const loading = ref(false)
const tags = ref<UserTag[]>([])
const newName = ref('')
const adding = ref(false)
const selectedId = ref(0)
const editing = ref(false)
const editName = ref('')
/** 正在处理的标签操作，如 "3:recognize" */
const pending = ref('')

const selected = computed(() => tags.value.find(tag => tag.id === selectedId.value))

watch([open, () => userid], ([value]) => {
    newName.value = ''
    selectedId.value = 0
    cancelEdit()
    if (value) {
        void load()
    }
})

function apply(data: UserTagList) {
    tags.value = data.list
    extras.saveTags(userid, data)
    emit('updated', data)
}

async function load() {
    loading.value = true
    try {
        apply(await fetchUserTags(userid))
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

/** 名称校验：空或超长时提示并返回空 */
function checkName(value: string): string {
    const name = value.trim()
    if (!name) {
        toast.error($L('请输入个性标签'))
        return ''
    }
    if (name.length > MAX_LENGTH) {
        toast.error($L('标签名称最多只能设置(*)个字', MAX_LENGTH))
        return ''
    }
    return name
}

async function run(key: string, action: Parameters<typeof changeUserTag>[0], data: Record<string, unknown>): Promise<boolean> {
    pending.value = key
    try {
        const result = await changeUserTag(action, data)
        apply(result.data)
        if (result.msg) {
            toast.success(result.msg)
        }
        return true
    } catch (error) {
        alertApiError(error)
        return false
    } finally {
        if (pending.value === key) {
            pending.value = ''
        }
    }
}

async function add() {
    const name = checkName(newName.value)
    if (!name || adding.value) {
        return
    }
    adding.value = true
    if (await run('add', 'add', {userid, name})) {
        newName.value = ''
    }
    adding.value = false
}

function select(tag: UserTag) {
    cancelEdit()
    selectedId.value = selectedId.value === tag.id ? 0 : tag.id
}

function recognize(tag: UserTag) {
    if (pending.value !== `${tag.id}:recognize`) {
        void run(`${tag.id}:recognize`, 'recognize', {tag_id: tag.id})
    }
}

function startEdit(tag: UserTag) {
    editing.value = true
    editName.value = tag.name
    void nextTick(() => editInput.value?.focus())
}

function cancelEdit() {
    editing.value = false
    editName.value = ''
}

async function saveEdit(tag: UserTag) {
    const name = checkName(editName.value)
    if (!name || pending.value === `${tag.id}:edit`) {
        return
    }
    if (name === tag.name || await run(`${tag.id}:edit`, 'update', {tag_id: tag.id, name})) {
        cancelEdit()
    }
}

function remove(tag: UserTag) {
    void dialog.confirm({
        title: $L('删除标签'),
        content: $L('确定要删除该标签吗？'),
        okType: 'danger',
        onOk: () => void run(`${tag.id}:delete`, 'delete', {tag_id: tag.id}),
    })
}

/** 底部操作按钮；窄屏只显示图标（方形），给左边的标签名、创建人多留位置 */
const action = computed(() => windowState.portrait
    ? 'inline-flex size-[34px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[18px] text-text-2 hover:bg-fill-hover hover:text-text disabled:cursor-default disabled:opacity-50'
    : 'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-[13px] text-text-2 hover:bg-fill-hover hover:text-text disabled:cursor-default disabled:opacity-50 [&_svg]:text-[15px]')
const INPUT = 'h-full min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-text-4'

/** 回车提交（输入法组字时的回车不算） */
function onEnter(event: KeyboardEvent, submit: () => void) {
    if (!event.isComposing) {
        submit()
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('个性标签管理')" :width="560">
        <!-- 添加：灰底圆角块，输入框、字数、按钮都在块里 -->
        <div class="flex h-10 items-center gap-2 rounded-[10px] bg-fill pr-1 pl-3">
            <input
                v-model="newName"
                :class="INPUT"
                :maxlength="MAX_LENGTH"
                :disabled="adding"
                :placeholder="$L('请输入个性标签')"
                @keydown.enter="onEnter($event, add)"
            >
            <span class="shrink-0 text-[12px] text-text-4">{{ newName.length }}/{{ MAX_LENGTH }}</span>
            <DooButton type="primary" size="small" :loading="adding" @click="add">{{ $L('添加') }}</DooButton>
        </div>
        <div v-if="loading && tags.length === 0" class="flex justify-center py-10"><DooSpin /></div>
        <div v-else-if="tags.length === 0" class="py-9 text-center text-text-3">
            <DooIcon class="text-[32px]" :icon="Tags" />
            <p class="mt-2">{{ $L('还没有个性标签，快来添加吧~') }}</p>
        </div>
        <template v-else>
            <!-- 胶囊：点名称选中，点大拇指直接认可 / 取消；自己认可过的主色描边、数字块填主色，选中时再加光圈 -->
            <ul class="mt-[18px] flex max-h-80 flex-wrap gap-2.5 overflow-y-auto p-[3px]">
                <li
                    v-for="tag in tags"
                    :key="tag.id"
                    class="flex h-[34px] max-w-full items-center rounded-full pr-[5px] text-[14px] text-text transition-shadow"
                    :class="[
                        tag.recognized ? 'ring-1 ring-primary ring-inset' : 'ring-1 ring-border ring-inset hover:ring-text-4',
                        tag.id === selectedId && 'shadow-[0_0_0_3px_var(--color-focus-ring-soft)]',
                    ]"
                >
                    <button type="button" class="h-full min-w-0 cursor-pointer truncate rounded-l-full pr-1.5 pl-3.5" @click="select(tag)">{{ tag.name }}</button>
                    <button
                        type="button"
                        class="flex h-6 shrink-0 cursor-pointer items-center gap-[3px] rounded-full px-2 text-[12px] transition disabled:cursor-default disabled:opacity-50"
                        :class="tag.recognized ? 'bg-primary text-on-accent hover:opacity-85' : 'bg-fill text-text-2 hover:bg-fill-pressed'"
                        :disabled="pending === `${tag.id}:recognize`"
                        @click="recognize(tag)"
                    >
                        <DooIcon class="text-[13px]" :icon="ThumbsUp" />{{ tag.recognition_total }}
                    </button>
                </li>
            </ul>
            <!-- 底部操作栏：未选中时是提示，选中后是信息 + 操作，编辑时是输入框；高度固定，切换编辑不跳 -->
            <div class="mt-[15px] mb-3 flex min-h-[55px] items-center gap-1 border-t border-fill-hover pt-2.5">
                <div v-if="selected && editing" class="flex h-11 min-w-0 flex-1 items-center gap-1 rounded-[10px] pr-1.5 pl-3 ring-2 ring-primary ring-inset">
                    <input
                        ref="editInput"
                        v-model="editName"
                        :class="INPUT"
                        :maxlength="MAX_LENGTH"
                        :disabled="pending === `${selected.id}:edit`"
                        @keydown.enter="onEnter($event, () => saveEdit(selected!))"
                    >
                    <DooButton size="small" @click="cancelEdit">{{ $L('取消') }}</DooButton>
                    <DooButton type="primary" size="small" :loading="pending === `${selected.id}:edit`" @click="saveEdit(selected)">{{ $L('保存') }}</DooButton>
                </div>
                <template v-else-if="selected">
                    <div class="mr-1 min-w-0 flex-1 truncate text-[13px] text-text-3">
                        <span class="font-medium text-text">{{ selected.name }}</span>
                        <template v-if="selected.created_by_name"><span class="mx-1.5">·</span>{{ $L('由(*)创建', selected.created_by_name) }}</template>
                    </div>
                    <button
                        type="button"
                        :class="[action, selected.recognized && 'text-primary!']"
                        :title="selected.recognized ? $L('已认可') : $L('认可')"
                        :disabled="pending === `${selected.id}:recognize`"
                        @click="recognize(selected)"
                    >
                        <DooIcon :icon="ThumbsUp" /><span v-if="!windowState.portrait">{{ selected.recognized ? $L('已认可') : $L('认可') }}</span>
                    </button>
                    <button v-if="selected.can_edit" type="button" :class="action" :title="$L('编辑')" @click="startEdit(selected)">
                        <DooIcon :icon="Pencil" /><span v-if="!windowState.portrait">{{ $L('编辑') }}</span>
                    </button>
                    <button
                        v-if="selected.can_delete"
                        type="button"
                        :class="[action, 'hover:text-danger']"
                        :title="$L('删除')"
                        :disabled="pending === `${selected.id}:delete`"
                        @click="remove(selected)"
                    >
                        <DooIcon :icon="Trash2" /><span v-if="!windowState.portrait">{{ $L('删除') }}</span>
                    </button>
                </template>
                <span v-else class="text-[13px] text-text-4">{{ $L('点击标签可认可、编辑或删除') }}</span>
            </div>
        </template>
    </DooModal>
</template>
