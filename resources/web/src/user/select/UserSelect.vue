<script setup lang="ts">
/**
 * 行内选择会员：已选头像一排 + 加号，点击打开选择会员弹窗；其余选项透传给弹窗（见 SelectOptions）
 * - contextmenuRemove：右键头像直接移除（同样经过 beforeSubmit）
 * - open()：从外面打开弹窗（如选了"指定成员"后直接弹出）；弹窗关闭后发 closed（如没选人时退回原来的选项）
 *
 * <UserSelect v-model="userids" :multiple-max="20" :project-id="projectId" />
 */
import {computed, ref, watch} from 'vue'
import {Plus} from 'lucide-vue-next'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {isGroupKey, type SelectKey, type SelectOptions} from './items'
import UserSelectModal from './UserSelectModal.vue'

const {avatarSize = 28, avatarName = false, addIcon = true, border = false, disabled = false, contextmenuRemove = false, ...options} = defineProps<SelectOptions & {
    avatarSize?: number
    /** 头像旁显示名字 */
    avatarName?: boolean
    /** 有已选时也显示加号（没选时总是显示） */
    addIcon?: boolean
    border?: boolean
    disabled?: boolean
    contextmenuRemove?: boolean
}>()

const value = defineModel<SelectKey[]>({default: () => []})

const emit = defineEmits<{
    closed: []
}>()

const dialogStore = useDialogStore()
const open = ref(false)
const removing = ref(false)

watch(open, show => {
    if (!show) {
        emit('closed')
    }
})

const groupOf = (key: `d:${number}`) => dialogStore.find(Number(key.slice(2)))
const showAdd = computed(() => !disabled && (addIcon || value.value.length === 0))

function show() {
    if (!disabled) {
        open.value = true
    }
}

async function onContextmenu(event: MouseEvent, key: SelectKey) {
    if (!contextmenuRemove) {
        return
    }
    event.preventDefault()
    if (disabled || removing.value || options.uncancelable?.includes(key)) {
        return
    }
    const keys = value.value.filter(item => item !== key)
    if (options.beforeSubmit) {
        removing.value = true
        try {
            if (await options.beforeSubmit(keys) === false) {
                return
            }
        } catch {
            return
        } finally {
            removing.value = false
        }
    }
    value.value = keys
}

defineExpose({open: show})
</script>

<template>
    <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 py-[3px]" :class="border && 'rounded-sm border border-border px-1.5'">
        <div
            v-for="key in value"
            :key="key"
            class="flex min-w-0 items-center gap-1.5"
            :class="disabled ? 'cursor-default' : 'cursor-pointer'"
            @click="show"
            @contextmenu="onContextmenu($event, key)"
        >
            <template v-if="isGroupKey(key)">
                <DialogAvatar :avatar="groupOf(key)?.avatar" :group-type="groupOf(key)?.group_type" :size="avatarSize" />
                <span v-if="avatarName" class="truncate text-text">{{ groupOf(key)?.name }}</span>
            </template>
            <template v-else>
                <UserAvatar :userid="key" :size="avatarSize" />
                <UserName v-if="avatarName" :userid="key" class="truncate text-text" />
            </template>
        </div>
        <button
            v-if="showAdd"
            type="button"
            class="flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-fill text-text-2 hover:bg-fill-hover"
            :style="{width: `${avatarSize}px`, height: `${avatarSize}px`, fontSize: `${Math.round(avatarSize / 2)}px`}"
            :aria-label="options.title ?? $L('选择会员')"
            @click="show"
        >
            <DooIcon :icon="Plus" />
        </button>
        <UserSelectModal v-model:open="open" v-model:value="value" v-bind="options" />
    </div>
</template>
