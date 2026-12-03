<script setup lang="ts">
/**
 * 个性标签预览（个人设置、团队管理编辑用户共用）：前 10 个标签、总数、"管理"打开标签弹窗
 * 数据取扩展资料缓存（调用方负责 load），弹窗里改动后缓存同步更新
 */
import {computed, ref} from 'vue'
import {Pencil} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {useUserExtraStore} from './extra'
import UserTagsModal from './UserTagsModal.vue'

const {userid} = defineProps<{userid: number}>()

const extras = useUserExtraStore()
const open = ref(false)

const tags = computed(() => extras.extras.get(userid)?.personal_tags ?? [])
const total = computed(() => extras.extras.get(userid)?.personal_tags_total ?? 0)
</script>

<template>
    <div class="flex flex-wrap items-center gap-2">
        <button
            v-for="tag in tags"
            :key="tag.id"
            type="button"
            class="flex h-[26px] max-w-40 cursor-pointer items-center gap-1 rounded-full bg-fill px-3 text-[13px]"
            :class="tag.recognized ? 'text-success-text' : 'text-text-2'"
            @click="open = true"
        >
            <span class="truncate">{{ tag.name }}</span>
            <span v-if="tag.recognition_total > 0" class="shrink-0 text-text-3">· {{ tag.recognition_total }}</span>
        </button>
        <span v-if="tags.length === 0" class="text-[13px] text-text-3">{{ $L('暂无个性标签') }}</span>
        <span v-if="total > tags.length" class="text-[13px] text-text-3">{{ $L('共(*)个', total) }}</span>
        <DooButton type="text" size="small" :icon="Pencil" @click="open = true">{{ $L('管理') }}</DooButton>
        <UserTagsModal v-model:open="open" :userid="userid" />
    </div>
</template>
