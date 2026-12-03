<script setup lang="ts">
/**
 * 任务描述只读页 /single/task/content/:taskId（描述历史里点"查看"打开），query history_id 为历史版本、history_title 为标题
 * - 标题：有 history_title 用它，否则"任务名 [保存时间]"
 * - 头部（App 里不显示，导航栏已有标题）：标题、"只读"标记、刷新（加载中显示加载圈，刷新时保留原内容）
 * - 拉不到报错后关闭窗口
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {RotateCw} from 'lucide-vue-next'
import {post} from '@/api/client'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import RichEditor from '@/editor/rich/RichEditor.vue'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'

interface ContentData {
    name?: string
    content?: string
    created_at?: string
}

const route = useRoute()

const params = computed(() => ({task_id: routeId(route.params['taskId']), history_id: routeId(route.query['history_id'])}))

const {data, spinning, reload} = useSingleLoad(params, async () => (await post<ContentData>('project/task/content', params.value)).data, {closeOnError: true})

const title = computed(() => {
    const historyTitle = route.query['history_title']
    if (typeof historyTitle === 'string' && historyTitle) {
        return historyTitle
    }
    return data.value?.name ? `${data.value.name} [${data.value.created_at ?? ''}]` : ''
})

usePageTitle(() => title.value)
</script>

<template>
    <main class="relative flex h-dvh flex-col bg-surface">
        <template v-if="data">
            <header v-if="!isApp" class="flex h-14 shrink-0 items-center gap-3 border-b border-separator px-4">
                <span class="min-w-0 truncate text-[16px] font-medium text-text select-text">{{ title }}</span>
                <DooTag class="shrink-0">{{ $L('只读') }}</DooTag>
                <span class="flex size-6 shrink-0 items-center justify-center text-[16px] text-text-2">
                    <DooSpin v-if="spinning" />
                    <button v-else type="button" class="flex cursor-pointer hover:text-text" :aria-label="$L('刷新')" @click="reload">
                        <DooIcon :icon="RotateCw" />
                    </button>
                </span>
            </header>
            <div class="relative min-h-0 flex-1 select-text">
                <RichEditor :model-value="data.content ?? ''" readonly />
            </div>
        </template>
        <div v-else-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
