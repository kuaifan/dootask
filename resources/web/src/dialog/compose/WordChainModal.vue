<script setup lang="ts">
/**
 * 接龙（命令 dialog.wordChain）：msgId 为 0 时发起，否则参与那条接龙
 * - 发起：主题默认"#接龙"，一条例子（可填接龙格式）+ 一条自己的昵称
 * - 参与：主题、例子不能改；名单合并同一接龙（uuid）的所有消息，只能改自己加的；点加号再加一条自己的昵称
 * - 没改动不能发送；内容重复时确认"重复内容将不再计入接龙结果"；发出时去掉空例子、重复内容
 * - 鼠标设备发起时自动聚焦主题（触屏不弹键盘）
 */
import {computed, nextTick, onScopeDispose, ref, useTemplateRef} from 'vue'
import {CirclePlus} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type DooInput from '@/ui/DooInput.vue'
import {useUserStore} from '@/user/store'
import {useMessageStore} from '../messages'
import {useDialogStore} from '../store'
import ComposeModal from './ComposeModal.vue'
import {sendCompose} from './send'
import {mergedChainList, type ChainItem} from './word-chain'

const user = useUserStore()
const dialogs = useDialogStore()
const messages = useMessageStore()
const touch = useTouch()
const topic = useTemplateRef<InstanceType<typeof DooInput>>('topic')
const listEl = useTemplateRef<HTMLElement>('listEl')

const open = ref(false)
const dialogId = ref(0)
const uuid = ref('')
const creator = ref(0)
const value = ref('')
const list = ref<ChainItem[]>([])
const original = ref('')
const loading = ref(false)

const creating = computed(() => uuid.value === '')
const source = computed(() => creating.value ? dialogs.find(dialogId.value)?.name ?? '' : '')
const items = computed(() => list.value.filter(item => item.type !== 'case'))
const changed = computed(() => JSON.stringify(list.value) !== original.value)

function mine(): ChainItem {
    return {id: Date.now(), type: 'text', userid: user.userId, text: user.info.nickname ?? ''}
}

function start({dialogId: id, msgId}: {dialogId: number, msgId: number}) {
    dialogId.value = id
    if (msgId === 0) {
        uuid.value = ''
        creator.value = user.userId
        value.value = `#${$L('接龙')} \n`
        list.value = [{id: Date.now() - 1, type: 'case', userid: user.userId, text: ''}, mine()]
        original.value = ''
    } else {
        const message = messages.find(msgId)
        if (!message) {
            return
        }
        const msg = message.msg ?? {}
        uuid.value = String(msg.uuid ?? '')
        creator.value = Number(msg.createid || msg.userid || message.userid)
        value.value = String(msg.text ?? '')
        list.value = mergedChainList(message)
        original.value = JSON.stringify(list.value)
    }
    open.value = true
}

onScopeDispose(registerCommand('dialog.wordChain', start))

function onOpened() {
    if (creating.value && !touch.value) {
        topic.value?.focus({cursor: 'end'})
    }
    scrollToEnd()
}

function scrollToEnd() {
    void nextTick(() => listEl.value?.lastElementChild?.scrollIntoView({block: 'nearest'}))
}

function add() {
    list.value.push(mine())
    scrollToEnd()
}

async function send() {
    const items: ChainItem[] = []
    const texts = new Set<string>()
    for (const item of list.value) {
        if ((item.text || item.type !== 'case') && !texts.has(item.text)) {
            texts.add(item.text)
            items.push(item)
        }
    }
    loading.value = true
    if (await sendCompose('dialog/msg/wordchain', {dialog_id: dialogId.value, text: value.value, list: items, uuid: uuid.value})) {
        open.value = false
    }
    loading.value = false
}

function submit() {
    if (!changed.value || loading.value) {
        return
    }
    if (!value.value.trim()) {
        toast.warning($L('请输入接龙主题'))
        return
    }
    const texts = list.value.map(item => item.text)
    if (new Set(texts).size !== texts.length) {
        void dialog.confirm({
            content: $L('重复内容将不再计入接龙结果'),
            cancelText: $L('返回编辑'),
            okText: $L('继续发送'),
            onOk: () => void send(),
        })
        return
    }
    void send()
}
</script>

<template>
    <ComposeModal
        v-model:open="open"
        :title="creating ? $L('发起接龙') : $L('接龙结果')"
        :source="source"
        :creator="creator"
        :creator-text="$L('发起，参与接龙目前共(*)人', items.length)"
        :disabled="!changed"
        :loading="loading"
        @send="submit"
        @opened="onOpened"
    >
        <DooInput
            ref="topic"
            v-model="value"
            type="textarea"
            :autosize="{minRows: 3, maxRows: 5}"
            :disabled="!creating"
            :placeholder="$L('请输入接龙主题')"
        />
        <ul ref="listEl" class="my-5 text-text-3">
            <template v-for="item in list" :key="item.id">
                <li v-if="item.type === 'case' && (creating || item.text)" class="flex gap-2.5 py-[5px]">
                    <span class="mt-0.5 h-7 min-w-7 shrink-0 rounded-full bg-fill px-2 text-center text-[12px] leading-7">{{ $L('[example_label].例') }}</span>
                    <DooInput v-model="item.text" :disabled="!creating" :placeholder="$L('可填写接龙格式')" />
                </li>
            </template>
            <li v-for="(item, index) in items" :key="item.id" class="flex gap-2.5 py-[5px]">
                <span class="mt-0.5 h-7 min-w-7 shrink-0 rounded-full bg-fill px-2 text-center text-[12px] leading-7">{{ index + 1 }}</span>
                <DooInput v-model="item.text" :disabled="item.userid !== user.userId" :placeholder="$L('请输入接龙内容')" />
            </li>
            <li class="py-[5px]">
                <button type="button" class="flex cursor-pointer text-[28px] text-text-3 pointer-fine:hover:text-text-2" :aria-label="$L('添加')" @click="add">
                    <DooIcon :icon="CirclePlus" />
                </button>
            </li>
        </ul>
    </ComposeModal>
</template>
