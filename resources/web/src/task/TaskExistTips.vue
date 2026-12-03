<script setup lang="ts">
/**
 * 计划时间冲突提示：check() 查负责人在这段时间里已有的任务，有冲突时弹窗列出（按负责人、项目分组）
 * 返回是否继续：没有冲突、或用户点「忽略并继续」为 true；取消为 false
 *
 * <TaskExistTips ref="existTips" />
 * if (!await existTips.value?.check({owners, times})) return
 */
import {ref} from 'vue'
import {get} from '@/api/client'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {groupConflicts, type ConflictOwner, type ConflictTask} from './conflicts'
import {rangeText} from './times'

const open = ref(false)
const owners = ref<ConflictOwner[]>([])
let resolve: ((value: boolean) => void) | undefined

function finish(value: boolean) {
    resolve?.(value)
    resolve = undefined
    open.value = false
}

async function check({owners: userids, times, taskId}: {owners: number[], times: readonly string[], taskId?: number}): Promise<boolean> {
    if (userids.length === 0 || !times[0] || !times[1]) {
        return true
    }
    const {data} = await get<{data: ConflictTask[]}>('project/task/easylists', {userid: userids, timerange: times, taskid: taskId}, {spinner: 600})
    const groups = groupConflicts(userids, data.data)
    if (groups.length === 0) {
        return true
    }
    owners.value = groups
    open.value = true
    return new Promise(done => {
        resolve = done
    })
}

defineExpose({check})
</script>

<template>
    <DooModal :open="open" :width="600" :title="$L('计划时间冲突提示')" @update:open="value => value || finish(false)">
        <div class="-mt-2 max-h-[500px] overflow-y-auto">
            <div v-for="owner in owners" :key="owner.userid" class="py-2">
                <div class="flex items-center gap-1.5">
                    <UserAvatar :userid="owner.userid" :size="28" />
                    <UserName :userid="owner.userid" class="truncate" />
                </div>
                <template v-for="project in owner.projects" :key="project.project_id">
                    <div class="mt-3 ml-[34px] truncate font-semibold" :title="project.project_name">{{ project.project_name }}</div>
                    <div v-for="item in project.list" :key="item.id" class="mt-2.5 mr-1.5 ml-[34px] flex narrow:mt-1.5 narrow:flex-col">
                        <div class="min-w-0 flex-1 truncate pr-3" :title="item.name">{{ item.name }}</div>
                        <div class="shrink-0 text-text-3">{{ rangeText(item.start_at, item.end_at) }}</div>
                    </div>
                </template>
            </div>
        </div>
        <template #footer>
            <DooButton @click="finish(false)">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" @click="finish(true)">{{ $L('忽略并继续') }}</DooButton>
        </template>
    </DooModal>
</template>
