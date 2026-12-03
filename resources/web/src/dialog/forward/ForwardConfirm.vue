<script setup lang="ts">
/**
 * 确认转发：转发对象头像、消息预览、选项、留言，确定后调转发接口
 * - 多条消息可选逐条转发（预览前 10 条）或合并转发（聊天记录卡片，预览前 4 条）
 * - 不显示原发送者信息（合并转发时没有）；对象里有 AI 机器人时可让 AI 开启新会话（先建新会话、清掉本地消息再转发）
 * - 两个选项记在本地
 */
import {computed, ref, watch} from 'vue'
import {useLocalStorage} from '@vueuse/core'
import {Circle, CircleCheck} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {isAiBotUser} from '@/user/bot'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {splitKeys, type SelectKey} from '@/user/select/items'
import {messageDesc} from '../message-desc'
import type {DialogMessage} from '../types'
import {provideReadonlyMessageList} from '../views/context'
import MessageContent from '../views/MessageContent.vue'
import {forwardMessages, startAiSessions} from './forward'
import ForwardTargets from './ForwardTargets.vue'

type Mode = 'one-by-one' | 'merge'

const {targets, messages} = defineProps<{
    targets: SelectKey[]
    messages: DialogMessage[]
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    /** 转发成功 */
    done: []
}>()

const ONE_BY_ONE_PREVIEW = 10
const MERGE_PREVIEW = 4

const basic = useUserBasicStore()

const mode = ref<Mode>('one-by-one')
const leaveMessage = ref('')
const loading = ref(false)
const aiNew = useLocalStorage('forwarder.ainew', true)
const showSender = useLocalStorage('forwarder.sender', true)

const multiple = computed(() => messages.length > 1)
const merge = computed(() => multiple.value && mode.value === 'merge')
const preview = computed(() => messages.slice(0, merge.value ? MERGE_PREVIEW : ONE_BY_ONE_PREVIEW))
const aiUsers = computed(() => splitKeys(targets).userids.filter(id => {
    const user = basic.users.get(id)
    return !!user && isAiBotUser(user)
}))

provideReadonlyMessageList(() => preview.value)

watch(open, show => {
    if (show) {
        mode.value = 'one-by-one'
        leaveMessage.value = ''
    }
})

function toggle(option: 'aiNew' | 'showSender') {
    if (!loading.value) {
        const target = option === 'aiNew' ? aiNew : showSender
        target.value = !target.value
    }
}

/** AI 开启新会话：逐个建新会话，清掉与它单聊的本地消息 */
async function aiSessions(): Promise<boolean> {
    if (!aiNew.value) {
        return true
    }
    try {
        await startAiSessions(aiUsers.value)
        return true
    } catch (error) {
        void dialog.error({title: $L('AI开启新会话失败'), content: error instanceof Error ? error.message : String(error)})
        return false
    }
}

async function submit() {
    if (loading.value) {
        return
    }
    loading.value = true
    try {
        if (!await aiSessions()) {
            return
        }
        const msg = await forwardMessages({
            ...splitKeys(targets),
            ids: messages.map(message => message.id),
            merge: merge.value,
            showSource: showSender.value,
            message: leaveMessage.value,
        })
        toast.success(msg)
        open.value = false
        emit('done')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :width="420" :title="$L('确认转发')">
        <ForwardTargets :targets="targets" class="-mt-2 pb-4" />

        <DooRadioGroup v-if="multiple" v-model="mode" class="pb-3">
            <DooRadio value="one-by-one">{{ $L('逐条转发') }}</DooRadio>
            <DooRadio value="merge">{{ $L('合并转发') }}</DooRadio>
        </DooRadioGroup>

        <div v-if="merge" class="mb-2 rounded-lg bg-fill p-3">
            <div class="mb-2 text-[13px] font-medium text-text">{{ $L('聊天记录') }}</div>
            <div v-for="item in preview" :key="item.id" class="flex items-center gap-1 text-[12px] leading-[22px] text-text-2">
                <UserAvatar :userid="item.userid" :size="16" :dot="false" />
                <UserName :userid="item.userid" class="shrink-0" />
                <span class="truncate">{{ messageDesc(item) }}</span>
            </div>
            <div class="mt-2 border-t border-separator pt-2 text-[12px] text-text-3">{{ $L('共(*)条消息', messages.length) }}</div>
        </div>
        <div v-else class="mb-2 flex flex-col gap-2">
            <div v-for="item in preview" :key="item.id" class="flex flex-col rounded-lg bg-fill p-2">
                <MessageContent :message="item" :self="false" />
            </div>
        </div>

        <ul class="flex flex-col gap-2 pt-1 pb-4">
            <li v-if="aiUsers.length > 0" class="flex cursor-pointer items-center gap-1.5 leading-[22px]" @click="toggle('aiNew')">
                <DooIcon :icon="aiNew ? CircleCheck : Circle" :solid="aiNew" class="shrink-0 text-[22px]" :class="aiNew ? 'text-primary' : 'text-text-4'" />
                <span class="truncate">{{ $L('AI开启新会话') }}</span>
            </li>
            <li v-if="!merge" class="flex cursor-pointer items-center gap-1.5 leading-[22px]" @click="toggle('showSender')">
                <DooIcon :icon="showSender ? Circle : CircleCheck" :solid="!showSender" class="shrink-0 text-[22px]" :class="showSender ? 'text-text-4' : 'text-primary'" />
                <span class="truncate">{{ $L('不显示原发送者信息') }}</span>
            </li>
        </ul>

        <DooInput
            v-model="leaveMessage"
            type="textarea"
            :rows="1"
            :autosize="{minRows: 1, maxRows: 3}"
            :maxlength="200000"
            :placeholder="$L('留言')"
            :disabled="loading"
            clearable
        />

        <template #footer>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('确定') }}({{ targets.length }})</DooButton>
        </template>
    </DooModal>
</template>
