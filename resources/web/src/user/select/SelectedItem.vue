<script setup lang="ts">
/**
 * 已选的一项：头像 + 名字，右侧移除（宽屏悬停才出现）或锁（不可取消）
 * - side：宽屏右栏；pop：宽屏底部弹出的已选列表；sheet：窄屏底部面板（行更高、移除按钮常显）
 */
import {computed} from 'vue'
import {Lock, X} from 'lucide-vue-next'
import DialogAvatar from '@/dialog/DialogAvatar.vue'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {isGroupKey, type SelectKey} from './items'

const {value, variant, locked = false, focused = false} = defineProps<{
    value: SelectKey
    variant: 'side' | 'pop' | 'sheet'
    locked?: boolean
    /** 按了一次退格，再按就移除它 */
    focused?: boolean
}>()

const emit = defineEmits<{
    remove: []
}>()

const dialogs = useDialogStore()
const group = computed(() => isGroupKey(value) ? dialogs.find(Number(value.slice(2))) : undefined)
const sheet = computed(() => variant === 'sheet')
const avatarSize = computed(() => sheet.value ? 36 : 28)
</script>

<template>
    <div
        class="group/item flex animate-slide-in items-center"
        :class="[
            sheet ? 'h-14 gap-3 pr-3 pl-5' : 'h-[38px] gap-2.5 rounded-lg pr-2 pl-2.5',
            !sheet && (variant === 'side' ? 'hover:bg-surface' : 'hover:bg-fill-hover'),
            focused && 'bg-fill-hover shadow-[inset_0_0_0_1.5px_var(--color-primary)]',
        ]"
    >
        <DialogAvatar v-if="isGroupKey(value)" :avatar="group?.avatar" :group-type="group?.group_type" :size="avatarSize" />
        <UserAvatar v-else :userid="value" :size="avatarSize" :dot="false" />
        <span class="min-w-0 flex-1 truncate" :class="sheet ? 'text-[16px]' : 'text-[13px]'">
            <template v-if="isGroupKey(value)">{{ group?.name }}</template>
            <UserName v-else :userid="value" />
        </span>
        <span v-if="locked" class="flex shrink-0 justify-center text-text-4" :class="sheet ? 'w-10 text-[16px]' : 'text-[13px]'" :title="$L('不可取消')">
            <DooIcon :icon="Lock" />
        </span>
        <button
            v-else
            type="button"
            class="flex shrink-0 cursor-pointer items-center justify-center text-text-3 hover:bg-fill-pressed hover:text-text"
            :class="sheet ? 'size-10 rounded-full text-[16px]' : ['size-[22px] rounded-md text-[13px] group-hover/item:opacity-100', !focused && 'opacity-0']"
            :aria-label="$L('移除')"
            :title="$L('移除')"
            @click.stop="emit('remove')"
        >
            <DooIcon :icon="X" />
        </button>
    </div>
</template>
