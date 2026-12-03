<script setup lang="ts">
/**
 * AI 员工私聊的「模型 | 权限」弹窗内容（会话窗口的模型快捷项、AI 助手浮窗的模型胶囊共用）
 * - 默认打开「模型」，页签上带当前值；没有 mode 时只列模型、不显示页签
 * - 选中后发 done（外面关掉气泡）；切到完全允许前先确认
 * - 管理员没放开到完全允许时，权限页底部写明最高到哪一档
 */
import {computed, ref} from 'vue'
import {Check} from 'lucide-vue-next'
import {$L} from '@/i18n'
import DooIcon from '@/ui/DooIcon.vue'
import {AI_MODE_ICON, AI_MODE_TONE, AI_MODES, aiModeDesc, aiModeName, confirmFullMode, type AiMode, type ModePicker} from './ai-mode'
import type {ModelPicker} from './models'

const {models, mode, name} = defineProps<{
    models: ModelPicker
    mode?: ModePicker
    /** 员工名，确认完全允许时用 */
    name: string
}>()

const emit = defineEmits<{done: []}>()

const tab = ref<'model' | 'mode'>('model')

const cap = computed(() => mode ? mode.options[mode.options.length - 1] : undefined)

function pickModel(id: string) {
    emit('done')
    if (id !== models.selectedId) {
        models.select(id)
    }
}

async function pickMode(value: AiMode) {
    emit('done')
    if (!mode || value === mode.current) {
        return
    }
    if (value === 'full' && !await confirmFullMode(name)) {
        return
    }
    mode.select(value)
}
</script>

<template>
    <div class="w-80 p-2">
        <div v-if="mode" class="mb-1.5 flex rounded-[9px] bg-fill p-0.5">
            <button
                v-for="item in (['model', 'mode'] as const)"
                :key="item"
                type="button"
                class="flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[7px] px-2.5 text-[13px]"
                :class="tab === item ? 'bg-surface-overlay font-medium text-text shadow-sm' : 'text-text-2'"
                @click="tab = item"
            >
                <span class="shrink-0">{{ item === 'model' ? $L('模型') : $L('权限') }}</span>
                <span class="truncate text-xs font-normal text-text-3">{{ item === 'model' ? models.selected?.label : aiModeName(mode.current) }}</span>
            </button>
        </div>
        <div v-if="tab === 'model'" class="max-h-80 overflow-y-auto">
            <template v-for="group in models.groups" :key="group.type">
                <div class="px-2.5 pt-1.5 pb-0.5 text-xs text-text-3">{{ group.label }}</div>
                <button
                    v-for="option in group.options"
                    :key="option.id"
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-sm text-text hover:bg-fill"
                    @click="pickModel(option.id)"
                >
                    <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
                    <DooIcon :icon="Check" class="shrink-0 text-primary" :class="option.id !== models.selectedId && 'invisible'" />
                </button>
            </template>
            <div v-if="models.groups.length === 0" class="px-2.5 py-2 text-sm text-text-3">{{ $L('暂无可用模型') }}</div>
        </div>
        <div v-else-if="mode">
            <div class="px-2.5 pt-1.5 pb-0.5 text-xs text-text-3">{{ $L('员工操作前要不要先问你') }}</div>
            <button
                v-for="item in AI_MODES.filter(value => mode!.options.includes(value))"
                :key="item"
                type="button"
                class="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-fill"
                @click="pickMode(item)"
            >
                <span class="flex size-7 shrink-0 items-center justify-center rounded-lg" :class="AI_MODE_TONE[item].icon">
                    <DooIcon :icon="AI_MODE_ICON[item]" />
                </span>
                <span class="min-w-0 flex-1">
                    <span class="block text-sm font-medium text-text">{{ aiModeName(item) }}</span>
                    <span class="block text-xs leading-[1.45] text-text-3">{{ aiModeDesc(item) }}</span>
                </span>
                <DooIcon :icon="Check" class="mt-1.5 shrink-0 text-primary" :class="item !== mode.current && 'invisible'" />
            </button>
            <div v-if="cap && cap !== 'full'" class="mx-1 mt-1 border-t border-separator px-1.5 pt-2 pb-0.5 text-xs text-text-3">
                {{ $L('管理员设置了最高到「(*)」', aiModeName(cap)) }}
            </div>
        </div>
    </div>
</template>
