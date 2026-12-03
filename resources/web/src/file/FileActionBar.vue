<script setup lang="ts">
/**
 * 底部中间的悬浮操作条（竖屏只显示图标）
 * - 剪切中：粘贴 "名称"（窗口不宽于 600 时不显示名称；多个时加"等(*)个文件"；在原文件夹里禁用）、取消剪切
 * - 多选中：剪切、打包下载（多于 1 项或含文件夹时显示，含只读项时禁用）、删除（含既非所有者也非创建者的项时禁用）、取消选择
 */
import {computed, type Component} from 'vue'
import {ClipboardPaste, Download, Scissors, Trash2, X} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {useUserStore} from '@/user/store'
import {canDeleteFile, selectionPack} from './menu'
import type {FileItem} from './store'

const NAME_MIN_WIDTH = 600

const {sheared, selected, folderId} = defineProps<{
    /** 剪切中的文件（第一个缓存里找不到时不显示剪切操作） */
    sheared: FileItem[]
    selected: FileItem[]
    folderId: number
}>()

const emit = defineEmits<{
    paste: []
    cancelShear: []
    shear: []
    pack: []
    remove: []
    cancelSelect: []
}>()

interface Action {
    key: string
    icon: Component
    label: string
    /** 标签里的文件名（超长省略）与其后的文字 */
    name?: string
    suffix?: string
    tone?: 'primary' | 'danger'
    disabled?: boolean
    onClick: () => void
}

const user = useUserStore()

const first = computed(() => sheared[0])

const groups = computed<Action[][]>(() => {
    if (first.value) {
        return [
            [{
                key: 'paste',
                icon: ClipboardPaste,
                label: $L('粘贴'),
                name: windowState.width > NAME_MIN_WIDTH ? first.value.name : '',
                suffix: sheared.length > 1 ? $L('等(*)个文件', sheared.length) : '',
                tone: 'primary',
                disabled: first.value.pid === folderId,
                onClick: () => emit('paste'),
            }],
            [{key: 'cancel', icon: X, label: $L('取消剪切'), onClick: () => emit('cancelShear')}],
        ]
    }
    if (selected.length === 0) {
        return []
    }
    const pack = selectionPack(selected)
    const actions: Action[] = [{key: 'shear', icon: Scissors, label: $L('剪切'), onClick: () => emit('shear')}]
    if (pack.show) {
        actions.push({key: 'pack', icon: Download, label: $L('打包下载'), disabled: pack.disabled, onClick: () => emit('pack')})
    }
    actions.push({
        key: 'remove',
        icon: Trash2,
        label: $L('删除'),
        tone: 'danger',
        disabled: selected.some(file => !canDeleteFile(file, user.userId)),
        onClick: () => emit('remove'),
    })
    return [actions, [{key: 'cancel', icon: X, label: $L('取消选择'), onClick: () => emit('cancelSelect')}]]
})
</script>

<template>
    <div
        v-if="groups.length > 0"
        class="absolute left-1/2 z-8 flex -translate-x-1/2 items-center rounded-3xl bg-surface-raised p-1 shadow-md"
        :class="windowState.portrait ? 'bottom-[calc(var(--safe-bottom)+16px)] gap-1.5 px-2.5' : 'bottom-6 gap-0.5'"
    >
        <template v-for="(group, index) in groups" :key="index">
            <div v-if="index > 0" class="mx-1 h-5 w-px shrink-0 bg-fill-pressed" />
            <div
                v-for="action in group"
                :key="action.key"
                class="flex shrink-0 items-center justify-center rounded-[20px]"
                :class="[
                    windowState.portrait ? 'size-10 text-[20px]' : 'h-9 px-3.5 text-[18px]',
                    action.tone === 'primary' ? 'text-primary' : action.tone === 'danger' ? 'text-danger' : 'text-text',
                    action.disabled ? 'cursor-not-allowed opacity-35' : ['cursor-pointer active:bg-fill-hover', !windowState.portrait && 'hover:bg-fill-hover'],
                ]"
                :title="windowState.portrait ? action.label : undefined"
                @click="!action.disabled && action.onClick()"
            >
                <DooIcon :icon="action.icon" />
                <!-- eslint-disable-next-line vue/singleline-html-element-content-newline -->
                <span v-if="!windowState.portrait" class="ml-1.5 flex items-center text-[13px] whitespace-nowrap">{{ action.label }}<template v-if="action.name">&nbsp;"<span class="inline-block max-w-30 truncate">{{ action.name }}</span>"</template>{{ action.suffix }}</span>
            </div>
        </template>
    </div>
</template>
