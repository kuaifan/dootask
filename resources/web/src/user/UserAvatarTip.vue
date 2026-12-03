<script setup lang="ts">
/**
 * 带资料卡的头像：鼠标悬停弹出昵称、部门、职位，离职 / 删除的用户带标记和时间
 * - 默认插槽放在资料前面（如「项目负责人」），#end 放在最后
 * - App、触屏、机器人不弹
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import type {Placement} from '@/ui/popper'
import {useTouch} from '@/ui/viewport'
import {dayjs} from '@/utils/dayjs'
import {useUserBasicStore} from './basic'
import UserAvatar from './UserAvatar.vue'

const {userid, size = 32, placement = 'bottom', openDelay = 600} = defineProps<{
    userid: number
    size?: number
    placement?: Placement
    openDelay?: number
}>()

defineSlots<{
    default?(): unknown
    end?(): unknown
}>()

const basic = useUserBasicStore()
const touch = useTouch()

const user = computed(() => userid > 0 ? basic.request(userid) : undefined)
const disabled = computed(() => isApp || touch.value || !user.value || !!user.value.bot)

function formatTime(value: string): string {
    return dayjs(value).format('YYYY-MM-DD HH:mm')
}
</script>

<template>
    <!-- 外层行高归零、都贴顶对齐：外层高度只由头像决定，不被父级行高撑高或在下面多留空隙 -->
    <DooPopover class="align-top leading-0" trigger="hover" :placement="placement" :open-delay="openDelay" :disabled="disabled">
        <UserAvatar class="align-top" :userid="userid" :size="size" />
        <template #content>
            <div v-if="user" class="px-3 py-2.5 text-[13px] leading-normal *:px-0.5 *:py-px">
                <slot />
                <p>
                    {{ $L('昵称') }}: {{ user.nickname }}
                    <em v-if="user.delete_at" class="ml-0.5 inline-block h-5 origin-right scale-90 rounded-[3px] bg-danger px-1.5 text-[12px] leading-5 whitespace-nowrap text-on-accent not-italic">{{ $L('已删除') }}</em>
                    <em v-else-if="user.disable_at" class="ml-0.5 inline-block h-5 origin-right scale-90 rounded-[3px] bg-danger px-1.5 text-[12px] leading-5 whitespace-nowrap text-on-accent not-italic">{{ $L('已离职') }}</em>
                </p>
                <p class="max-w-[220px] truncate" :title="user.department_name || ''">{{ $L('部门') }}: {{ user.department_name || '-' }}</p>
                <p>{{ $L('职位/职称') }}: {{ user.profession || '-' }}</p>
                <p v-if="user.delete_at"><strong>{{ $L('删除时间') }}: {{ formatTime(user.delete_at) }}</strong></p>
                <p v-else-if="user.disable_at"><strong>{{ $L('离职时间') }}: {{ formatTime(user.disable_at) }}</strong></p>
                <slot name="end" />
            </div>
        </template>
    </DooPopover>
</template>
