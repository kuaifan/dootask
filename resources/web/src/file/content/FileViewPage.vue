<script setup lang="ts">
/**
 * 移动端文件页（/manage/file/:folderId/:fileId 在页面栈里推入的一层）：铺满的查看 / 编辑，左上返回
 * - 本地没有这个文件时先拉（直接打开文件地址），拉不到报错并返回
 * - 有未保存修改时：返回键、安卓返回确认放弃；侧滑返回暂时禁用
 */
import {computed, onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {alertApiError} from '@/api/feedback'
import {goBack} from '@/app/navigation'
import {blockSwipeBack, onBackHandler} from '@/shell/back'
import NavBack from '@/shell/mobile/NavBack.vue'
import {useFileStore} from '../store'
import FileViewer from './FileViewer.vue'

const {fileId} = defineProps<{
    fileId: number
}>()

const route = useRoute()
const router = useRouter()
const store = useFileStore()
const viewer = useTemplateRef<InstanceType<typeof FileViewer>>('viewer')
const loading = ref(false)

const file = computed(() => store.find(fileId))
const onTop = computed(() => route.fullPath === router.currentRoute.value.fullPath)
const guarded = () => onTop.value && !!viewer.value?.dirty

watch(() => fileId, async id => {
    if (store.find(id)) {
        return
    }
    loading.value = true
    try {
        await store.loadOne(id)
    } catch (error) {
        alertApiError(error)
        goBack()
    } finally {
        loading.value = false
    }
}, {immediate: true})

async function leave() {
    if (await viewer.value?.confirmDiscard() !== false) {
        goBack()
    }
}

onScopeDispose(onBackHandler({active: guarded, back: leave}))
onScopeDispose(blockSwipeBack(guarded))
</script>

<template>
    <div class="flex flex-col bg-surface pt-(--safe-top) pb-(--safe-bottom)">
        <FileViewer v-if="file" ref="viewer" class="min-h-0 flex-1" :file>
            <template #back>
                <NavBack class="-ml-4" @click="leave" />
            </template>
        </FileViewer>
        <div v-else-if="loading" class="flex flex-1 items-center justify-center"><DooSpin /></div>
    </div>
</template>
