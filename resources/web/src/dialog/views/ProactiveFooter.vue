<script setup lang="ts">
/**
 * 主动消息底部：来自哪一项 + 「不再提醒这类」（关掉这个内置项或自定义项），关掉后可撤销
 * - 个人的只给消息的接收人（发起人）显示；关没关只记在本地，之后在 AI 应用「主动消息」里改
 * - 项目职责发到项目群的（project）给所有人显示来源，不能在这里关（在项目设置里改）
 */
import {computed, ref} from 'vue'
import {toastApiError} from '@/api/feedback'
import {proactiveSource, proactiveToggleKey, toggleProactive} from '@/ai/proactive'
import {$L} from '@/i18n'
import type {DialogAiProactive} from '../ai-run'

const {proactive, project = false} = defineProps<{
    proactive: DialogAiProactive
    project?: boolean
}>()

const off = ref(false)
const busy = ref(false)

const source = computed(() => proactiveSource(proactive))

async function toggle(enabled: boolean) {
    if (busy.value) {
        return
    }
    busy.value = true
    try {
        await toggleProactive(proactiveToggleKey(proactive), enabled)
        off.value = !enabled
    } catch (error) {
        toastApiError(error)
    } finally {
        busy.value = false
    }
}
</script>

<template>
    <div class="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-text-3" @click.stop>
        <template v-if="project">
            <span v-if="proactive.key === 'project_answer'">{{ $L('AI 回答，仅供参考') }} ·</span>
            <span>{{ $L('来自「(*)」', source) }}</span>
        </template>
        <template v-else>
            <span v-if="off">{{ $L('已关闭「(*)」', source) }}</span>
            <span v-else>{{ $L('来自「(*)」', source) }}</span>
            <span>·</span>
            <button type="button" class="hover:text-primary disabled:opacity-60" :disabled="busy" @click="toggle(off)">
                {{ off ? $L('撤销') : $L('不再提醒这类') }}
            </button>
        </template>
    </div>
</template>
