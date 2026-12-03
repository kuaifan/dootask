<script setup lang="ts">
/**
 * 站内加入项目弹窗（命令 project.invite，站内点到邀请链接时打开）
 */
import {$L} from '@/i18n'
import {onScopeDispose, ref} from 'vue'
import {CircleCheck} from 'lucide-vue-next'
import {registerCommand} from '@/shell/commands'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useProjectInvite} from './invite'

const open = ref(false)
const {loading, joining, already, project, load, join, goProject} = useProjectInvite()

onScopeDispose(registerCommand('project.invite', code => {
    open.value = true
    void load(code)
}))

function enter() {
    open.value = false
    goProject()
}

async function onJoin() {
    if (await join()) {
        open.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('加入项目')">
        <div v-if="loading" class="my-3 flex items-center justify-center">
            <DooSpin class="text-[24px]" />
        </div>
        <div v-else-if="project">
            <p class="mb-3 text-[16px] font-bold">{{ project.name }}</p>
            <div v-if="project.desc" class="max-h-[300px] max-w-[460px] overflow-auto select-text">
                <MarkdownView plain :text="project.desc" />
            </div>
            <div v-else>{{ $L('暂无介绍') }}</div>
        </div>
        <p v-else>{{ $L('邀请地址不存在或已被删除！') }}</p>
        <template #footer>
            <template v-if="project && already">
                <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
                <DooButton type="primary" :icon="CircleCheck" @click="enter">{{ $L('已加入') }}</DooButton>
            </template>
            <template v-else-if="project">
                <DooButton :disabled="joining" @click="open = false">{{ $L('取消') }}</DooButton>
                <DooButton type="primary" :loading="joining" @click="onJoin">{{ $L('加入项目') }}</DooButton>
            </template>
            <DooButton v-else @click="open = false">{{ $L('关闭') }}</DooButton>
        </template>
    </DooModal>
</template>
