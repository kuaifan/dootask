<script setup lang="ts">
/**
 * 发起投票（命令 dialog.vote）：主题 + 至少两个选项（可加减）+ 允许多选、匿名投票
 * - 投票、再次发送、结束投票在消息里（VoteContent.vue）
 * - 鼠标设备打开时自动聚焦主题（触屏不弹键盘）
 */
import {computed, nextTick, onScopeDispose, ref, useTemplateRef} from 'vue'
import {CircleMinus, CirclePlus} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type DooInput from '@/ui/DooInput.vue'
import {useUserStore} from '@/user/store'
import {useDialogStore} from '../store'
import ComposeModal from './ComposeModal.vue'
import {sendCompose} from './send'

interface VoteOption {
    id: number
    text: string
}

const MIN_OPTIONS = 2

const user = useUserStore()
const dialogs = useDialogStore()
const touch = useTouch()
const topic = useTemplateRef<InstanceType<typeof DooInput>>('topic')
const listEl = useTemplateRef<HTMLElement>('listEl')

const open = ref(false)
const dialogId = ref(0)
const value = ref('')
const options = ref<VoteOption[]>([])
const multiple = ref(0)
const anonymous = ref(0)
const loading = ref(false)

const source = computed(() => dialogs.find(dialogId.value)?.name ?? '')

function start(id: number) {
    dialogId.value = id
    value.value = ''
    options.value = [{id: Date.now(), text: ''}, {id: Date.now() + 1, text: ''}]
    multiple.value = 0
    anonymous.value = 0
    open.value = true
}

onScopeDispose(registerCommand('dialog.vote', start))

function onOpened() {
    if (!touch.value) {
        topic.value?.focus()
    }
}

function add() {
    options.value.push({id: Date.now(), text: ''})
    void nextTick(() => listEl.value?.lastElementChild?.scrollIntoView({block: 'nearest'}))
}

function remove(index: number) {
    if (options.value.length > MIN_OPTIONS) {
        options.value.splice(index, 1)
    }
}

async function submit() {
    if (loading.value) {
        return
    }
    if (!value.value.trim()) {
        toast.warning($L('请输入投票主题'))
        return
    }
    if (options.value.some(item => !item.text.trim())) {
        toast.warning($L('请输入选项内容'))
        return
    }
    loading.value = true
    if (await sendCompose('dialog/msg/vote', {
        dialog_id: dialogId.value,
        text: value.value,
        list: options.value,
        uuid: '',
        multiple: multiple.value,
        anonymous: anonymous.value,
    })) {
        open.value = false
    }
    loading.value = false
}
</script>

<template>
    <ComposeModal
        v-model:open="open"
        :title="$L('发起投票')"
        :source="source"
        :creator="user.userId"
        :creator-text="$L('发起')"
        :loading="loading"
        @send="submit"
        @opened="onOpened"
    >
        <DooInput ref="topic" v-model="value" type="textarea" :autosize="{minRows: 3, maxRows: 5}" :placeholder="$L('请输入投票主题')" />
        <ul ref="listEl" class="my-5 text-text-3">
            <li v-for="(item, index) in options" :key="item.id" class="flex gap-2.5 py-[5px]">
                <button
                    type="button"
                    class="flex cursor-pointer text-[26px] pointer-fine:hover:text-text-2 disabled:cursor-not-allowed disabled:opacity-50"
                    :disabled="options.length <= MIN_OPTIONS"
                    :aria-label="$L('删除')"
                    @click="remove(index)"
                >
                    <DooIcon :icon="CircleMinus" class="my-[3px]" />
                </button>
                <DooInput v-model="item.text" :placeholder="$L('请输入选项内容')" />
            </li>
            <li class="py-[5px]">
                <button type="button" class="flex cursor-pointer text-[28px] pointer-fine:hover:text-text-2" :aria-label="$L('添加')" @click="add">
                    <DooIcon :icon="CirclePlus" />
                </button>
            </li>
        </ul>
        <label class="flex cursor-pointer items-center border-t border-separator px-[5px] py-2.5">
            <span class="flex-1">{{ $L('允许多选') }}</span>
            <DooSwitch v-model="multiple" :true-value="1" :false-value="0" />
        </label>
        <label class="flex cursor-pointer items-center border-y border-separator px-[5px] py-2.5">
            <span class="flex-1">{{ $L('匿名投票') }}</span>
            <DooSwitch v-model="anonymous" :true-value="1" :false-value="0" />
        </label>
    </ComposeModal>
</template>
