<script setup lang="ts">
/**
 * 任务标签选择（任务详情的标签气泡里）：点选 / 取消，超过 max 提示；标签多于 5 个或在搜索时显示搜索框
 * - 已选但项目里已没有的标签排在最前，仍可取消
 * - 底部「添加标签」emit add（带上搜索词，用作新标签名称）
 *
 * <TaskTagSelect v-model="tags" :source="projectTags" :loading :max="10" @add="onAdd" />
 */
import {computed, ref} from 'vue'
import {Check, Plus} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {DEFAULT_TAG_COLOR} from '@/task/tag-colors'
import type {TaskTag} from '@/task/types'
import {toast} from '@/ui/toast'
import type {ProjectTag} from './tags'

const {source, loading = false, max = 0} = defineProps<{
    source: readonly ProjectTag[]
    loading?: boolean
    max?: number
}>()

const emit = defineEmits<{
    add: [name: string]
}>()

const model = defineModel<TaskTag[]>({required: true})
const query = ref('')

const list = computed(() => {
    const missing = model.value.filter(tag => !source.some(item => item.name === tag.name))
    const all: Array<{name: string, color?: string | null, desc?: string | null}> = [...missing, ...source]
    const keyword = query.value.toLowerCase()
    return all.filter(tag => tag.name.toLowerCase().includes(keyword))
})

const searchable = computed(() => list.value.length > 5 || !!query.value)

const selected = (name: string) => model.value.some(tag => tag.name === name)

function toggle(tag: {name: string, color?: string | null}) {
    if (selected(tag.name)) {
        model.value = model.value.filter(item => item.name !== tag.name)
        return
    }
    if (max > 0 && model.value.length >= max) {
        toast.warning($L('最多只能选择(*)个标签', max))
        return
    }
    model.value = [...model.value, {name: tag.name, color: tag.color}]
}

defineExpose({clearSearch: () => (query.value = '')})
</script>

<template>
    <div class="relative flex w-full flex-col">
        <div v-if="searchable" class="border-b border-separator pb-2">
            <DooInput v-model="query" :placeholder="$L('搜索标签')" />
        </div>
        <div class="-mx-3 max-h-[300px] flex-1 overflow-y-auto px-3">
            <template v-if="list.length > 0">
                <div
                    v-for="tag in list"
                    :key="tag.name"
                    class="mb-1.5 flex cursor-pointer items-start rounded-md px-3 py-2 last:mb-3"
                    :class="[selected(tag.name) ? 'bg-info-soft' : 'hover:bg-fill-hover', searchable ? 'first:mt-3' : '']"
                    @click="toggle(tag)"
                >
                    <div class="mt-0.5 mr-2 size-4 shrink-0 rounded" :style="{backgroundColor: tag.color || DEFAULT_TAG_COLOR}" />
                    <div class="min-w-0 flex-1">
                        <div class="text-[14px] leading-5 text-text">{{ tag.name }}</div>
                        <div v-if="tag.desc" class="mt-0.5 text-[12px] text-text-3">{{ tag.desc }}</div>
                    </div>
                    <div v-if="selected(tag.name)" class="ml-3 flex h-5 items-center text-primary">
                        <DooIcon :icon="Check" />
                    </div>
                </div>
            </template>
            <div v-else-if="!loading" class="mb-3 py-2 text-center text-text-3" :class="{'mt-3': searchable}">{{ $L('暂无标签') }}</div>
        </div>
        <div class="border-t border-separator pt-2">
            <div class="flex cursor-pointer items-center justify-center gap-1 rounded-md pt-1 pb-0.5 text-primary transition-colors hover:text-primary-hover" @click="emit('add', query)">
                <DooIcon :icon="Plus" />
                <span>{{ $L('添加标签') }}</span>
            </div>
        </div>
        <DooSpin v-if="loading" fix />
    </div>
</template>
