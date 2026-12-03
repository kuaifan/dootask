<script setup lang="ts">
/**
 * 会话头像（群组、部门群、项目群、任务群，或没有对方资料的单聊）：有图显示图，没图或加载失败按类型显示彩色底图标
 * 成员头像用 UserAvatar；圆形，外部可用 class 改圆角
 */
import {computed, ref, watch} from 'vue'
import {Layers, ListTodo, User, Users} from 'lucide-vue-next'

const {avatar = '', groupType = '', person = false, size = 42} = defineProps<{
    avatar?: string
    /** department、project、task、okr，其他按普通群 */
    groupType?: string
    /** 单聊但没有对方资料：单人图标 */
    person?: boolean
    size?: number
}>()

type Kind = 'group' | 'department' | 'project' | 'task'

const KINDS: Record<string, Kind> = {department: 'department', project: 'project', task: 'task', okr: 'task'}
const ICONS = {group: Users, department: Users, project: Layers, task: ListTodo}
const BACKGROUNDS = {group: 'bg-group', department: 'bg-group-department', project: 'bg-group-project', task: 'bg-group-task'}
// 各字形在方框里的占比不同，按比例换算到同样的视觉大小
const RATIOS: Partial<Record<Kind, number>> = {project: 0.6, task: 0.57}

const imgError = ref(false)
watch(() => avatar, () => {
    imgError.value = false
})

const kind = computed<Kind>(() => person ? 'group' : KINDS[groupType] ?? 'group')
const icon = computed(() => person ? User : ICONS[kind.value])
const iconSize = computed(() => `${Math.round(size * (person ? 0.5 : RATIOS[kind.value] ?? 0.5))}px`)
</script>

<template>
    <span
        class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full"
        :class="avatar && !imgError ? undefined : ['text-on-accent', BACKGROUNDS[kind]]"
        :style="{width: `${size}px`, height: `${size}px`}"
    >
        <img v-if="avatar && !imgError" :src="avatar" alt="" class="size-full object-cover" @error="imgError = true">
        <DooIcon v-else :icon="icon" :style="{fontSize: iconSize}" />
    </span>
</template>
