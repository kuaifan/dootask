<script setup lang="ts">
/**
 * 投票消息：标题行（单选 / 多选、匿名 / 实名）、说明文字
 * - 我还没投：选项（单选圆点 / 多选圆框）+"立即投票"
 * - 我投过了：每个选项的票数、占比、进度条，实名时显示投票人头像；发起人在投票进行中可以"再次发送""结束投票"
 * - 未提交的选择只记在内存里（同旧版）
 */
import {computed, reactive, ref} from 'vue'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import type {ChoiceValue} from '@/ui/choice'
import {useMessageStore} from '../messages'
import {formatTextMessage} from '../text-format'
import type {DialogMessage} from '../types'
import './content.css'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

interface VoteOption {
    id: ChoiceValue
    text: string
}

interface VoteRecord {
    userid: number
    votes: ChoiceValue[]
}

type VoteAction = 'vote' | 'again' | 'finish'

/** 各投票未提交的选择（按 uuid） */
const drafts = reactive(new Map<string, ChoiceValue[]>())

const user = useUserStore()
const messages = useMessageStore()
const loading = ref(false)

const msg = computed(() => message.msg ?? {})
const uuid = computed(() => String(msg.value.uuid ?? ''))
const multiple = computed(() => Number(msg.value.multiple) === 1)
const anonymous = computed(() => Number(msg.value.anonymous) === 1)
const options = computed(() => Array.isArray(msg.value.list) ? msg.value.list as VoteOption[] : [])
const records = computed(() => Array.isArray(msg.value.votes) ? msg.value.votes as VoteRecord[] : [])
const voted = computed(() => records.value.some(item => Number(item.userid) === user.userId))
const html = computed(() => formatTextMessage(String(msg.value.text ?? ''), user.userId))
const canManage = computed(() => Number(msg.value.state) === 1 && Number(msg.value.userid) === user.userId)

const selected = computed<ChoiceValue[]>({
    get: () => drafts.get(uuid.value) ?? [],
    set: value => drafts.set(uuid.value, value),
})
const single = computed<ChoiceValue | undefined>({
    get: () => selected.value[0],
    set: value => selected.value = value === undefined ? [] : [value],
})

function result(id: ChoiceValue) {
    // 服务端存的投票项是字符串，选项 id 是数字
    const voters = records.value.filter(item => item.votes?.some(vote => String(vote) === String(id)))
    const percent = records.value.length ? voters.length / records.value.length * 100 : 0
    return {voters, count: voters.length, percent}
}

async function submit(type: VoteAction) {
    loading.value = true
    try {
        const {data} = await post<DialogMessage | DialogMessage[]>('dialog/msg/vote', {
            dialog_id: message.dialog_id,
            uuid: uuid.value,
            vote: selected.value,
            type,
        })
        if (type === 'again') {
            toast.success($L('已发送'))
        }
        messages.save(data)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function confirm(type: 'again' | 'finish') {
    dialog.confirm({
        content: type === 'finish' ? $L('确定结束投票？') : $L('再次发送投票？'),
        okType: type === 'finish' ? 'warning' : undefined,
        onOk: () => submit(type),
    })
}
</script>

<template>
    <div class="vote-content max-w-[300px] min-w-[200px] text-[14px] leading-5" :class="{'is-self': self}">
        <div class="mb-2 flex items-center leading-[18px]" :class="self ? 'text-text' : 'text-success-text'">
            <svg viewBox="0 0 1024 1024" class="size-4 shrink-0 fill-current" aria-hidden="true">
                <path d="M907.9 875.2H563.4L905.7 533c45.9-45.9 45.9-120.6 0-166.5L656.9 117.8c-44.4-44.4-122.2-44.3-166.4 0L118.4 489.9c-45.9 45.9-45.9 120.5 0 166.4l218.9 218.9H116.1c-17.7 0-32.1 14.4-32.1 32.1s14.4 32.1 32.1 32.1H908c17.7 0 32.1-14.4 32.1-32.1s-14.5-32.1-32.2-32.1z m-495.4-15.5L163.8 610.9c-10-10-15.5-23.4-15.5-37.8 0-14.4 5.5-27.8 15.5-37.8l372.1-372.1c10-10 23.4-15.6 37.8-15.6 14.3 0 27.8 5.5 37.8 15.6L860.3 412c20.8 20.9 20.8 54.8 0 75.7l-372.1 372c-9.7 9.7-22.4 14.9-35.2 15.5h-5.2c-12.8-0.6-25.5-5.8-35.3-15.5z" />
                <path d="M503.9 750.2l246.9-246.9c12.5-12.5 12.5-32.9 0-45.4s-32.9-12.5-45.4 0L458.5 704.8c-3 2.9-6.4 3.4-8.2 3.4-1.8 0-5.2-0.5-8.2-3.4L318.6 581.4c-12.5-12.5-32.9-12.5-45.4 0s-12.5 32.9 0 45.4l123.5 123.4c14.3 14.3 33.3 22.2 53.5 22.2 20.3 0 39.4-7.9 53.7-22.2z" />
            </svg>
            <em class="p-1 font-bold not-italic">{{ $L('投票') }}</em>
            <span v-for="label in [multiple ? $L('多选') : $L('单选'), anonymous ? $L('匿名') : $L('实名')]" :key="label" class="mx-1 rounded-[3px] px-1 py-0.5 text-[12px] leading-[14px]" :class="self ? 'bg-surface' : 'bg-info-soft text-info-text'">
                {{ label }}
            </span>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的富文本 -->
        <div class="message-text p-0.5" :class="{'is-self': self}" v-html="html" />
        <template v-if="!voted">
            <DooCheckboxGroup v-if="multiple" v-model="selected" vertical class="vote-choices">
                <DooCheckbox v-for="item in options" :key="item.id" :value="item.id">{{ item.text }}</DooCheckbox>
            </DooCheckboxGroup>
            <DooRadioGroup v-else v-model="single" vertical class="vote-choices">
                <DooRadio v-for="item in options" :key="item.id" :value="item.id">{{ item.text }}</DooRadio>
            </DooRadioGroup>
            <div class="flex gap-2.5 pt-2.5 pb-[5px] *:flex-1">
                <DooButton v-if="selected.length === 0" disabled>{{ $L('请选择后投票') }}</DooButton>
                <DooButton v-else type="warning" :loading="loading" @click="submit('vote')">{{ $L('立即投票') }}</DooButton>
            </div>
        </template>
        <template v-else>
            <ul class="mt-3.5 text-[12px]">
                <li v-for="item in options" :key="item.id" class="mb-3.5 last:mb-2.5">
                    <div class="mb-[3px]">{{ item.text }}</div>
                    <div class="flex justify-between">
                        <span>{{ result(item.id).count }}{{ $L('[vote_unit].票') }}</span>
                        <span class="mr-2.5">{{ result(item.id).percent.toFixed(2) }}%</span>
                    </div>
                    <DooProgress :percent="result(item.id).percent" :stroke-width="5" hide-info />
                    <div v-if="!anonymous" class="mt-1 flex gap-0.5 overflow-auto pb-1">
                        <UserAvatar v-for="voter in result(item.id).voters" :key="voter.userid" :userid="voter.userid" :size="18" />
                    </div>
                </li>
            </ul>
            <div v-if="canManage" class="flex gap-2.5 pt-2.5 pb-[5px] *:flex-1">
                <DooButton type="warning" :loading="loading" @click="confirm('again')">{{ $L('再次发送') }}</DooButton>
                <DooButton type="warning" :loading="loading" @click="confirm('finish')">{{ $L('结束投票') }}</DooButton>
            </div>
        </template>
    </div>
</template>
