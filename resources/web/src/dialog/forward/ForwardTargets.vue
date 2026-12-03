<script setup lang="ts">
/**
 * 转发、发送文件的对象头像条：群组显示会话头像，成员显示用户头像；只有一个对象时带名称，多了横向滚动
 *
 * <ForwardTargets :targets="targets" />
 */
import {isGroupKey, type SelectKey} from '@/user/select/items'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import DialogAvatar from '../DialogAvatar.vue'
import {useDialogStore} from '../store'

const {targets} = defineProps<{
    targets: SelectKey[]
}>()

const dialogStore = useDialogStore()

const groupOf = (key: `d:${number}`) => dialogStore.find(Number(key.slice(2)))
</script>

<template>
    <div class="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        <div v-for="key in targets" :key="key" class="flex min-w-0 shrink-0 items-center gap-[5px]">
            <template v-if="isGroupKey(key)">
                <DialogAvatar :avatar="groupOf(key)?.avatar" :group-type="groupOf(key)?.group_type" :size="32" />
                <span v-if="targets.length === 1" class="truncate">{{ groupOf(key)?.name }}</span>
            </template>
            <template v-else>
                <UserAvatar :userid="key" :size="32" />
                <UserName v-if="targets.length === 1" :userid="key" class="truncate" />
            </template>
        </div>
    </div>
</template>
