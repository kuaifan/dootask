<script setup lang="ts">
/**
 * 项目动态抽屉（720 宽）
 */
import ProjectLog from '../ProjectLog.vue'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})
</script>

<template>
    <DooDrawer v-model:open="open" :size="720">
        <div class="absolute inset-0 overflow-auto p-5">
            <ProjectLog :project-id="projectId" title />
        </div>
    </DooDrawer>
</template>
