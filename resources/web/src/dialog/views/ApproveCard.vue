<script setup lang="ts">
/**
 * 审批通知卡片（模板消息 approve_reviewer / approve_submitter / approve_notifier / approve_comment_notifier）
 * - 标题、状态、申请人、详情（类型、起止时间、事由）或评论内容，附图按图片消息的规则缩放
 * - 审批名称、类型、星期由服务端给中文原文，这里翻译
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import {fitImage} from '@/media/fit-image'

export interface ApproveData {
    id?: number
    nickname?: string
    start_nickname?: string
    comment_nickname?: string
    comment_content?: string
    proc_def_name?: string
    department?: string
    type?: string
    start_time?: string
    start_day_of_week?: string
    end_time?: string
    end_day_of_week?: string
    description?: string
    thumb?: {url: string, width: number, height: number}
}

const {kind, data, action = '', finished = false} = defineProps<{
    kind: 'reviewer' | 'submitter' | 'notifier' | 'comment'
    data: ApproveData
    action?: string
    finished?: boolean
}>()

const APPROVE_IMAGE_RATIO = 5

const name = computed(() => $L(data.proc_def_name ?? ''))

const title = computed(() => {
    switch (kind) {
        case 'reviewer':
            return $L('(*)提交的「(*)」待你审批', data.nickname ?? '', name.value)
        case 'submitter':
            return action === 'pass' ? $L('您发起的「(*)」已通过', name.value) : $L('您发起的「(*)」被(*)拒绝', name.value, data.nickname ?? '')
        case 'notifier':
            return $L('抄送(*)提交的「(*)」记录', data.nickname ?? '', name.value)
        default:
            return $L('(*)评论了(*)的「(*)」审批', data.comment_nickname ?? '', data.nickname ?? '', name.value)
    }
})

const status = computed(() => {
    if (kind === 'notifier') {
        return finished ? $L('已完成') : $L('审批中')
    }
    switch (action) {
        case 'pass':
            return kind === 'reviewer' ? $L('已同意') : $L('已通过')
        case 'refuse':
            return $L('已拒绝')
        case 'withdraw':
            return $L('已撤销')
        default:
            return kind === 'reviewer' ? $L('待审批') : $L('处理中')
    }
})

const applicant = computed(() => kind === 'submitter' ? data.start_nickname : data.nickname)

const image = computed(() => {
    const thumb = data.thumb
    return thumb?.url && (kind === 'reviewer' || kind === 'comment') ? fitImage(thumb.url, thumb.width, thumb.height, {ratio: APPROVE_IMAGE_RATIO}) : null
})

function weekday(day?: string) {
    return day ? ` (${$L(day)})` : ''
}
</script>

<template>
    <div class="open-approve-details inline-block w-[280px] max-w-full max-md:w-[300px]" :data-id="data.id">
        <b>{{ title }}</b>
        <div class="mt-2.5 border-t border-separator pb-2.5 break-all *:mb-[3px] [&>b]:inline-block [&>b]:mb-[5px] [&>p:first-child]:py-[15px]">
            <p v-if="kind !== 'comment'">{{ $L('状态') }}：<b>{{ status }}</b></p>
            <p>{{ $L('申请人') }}：<span class="mark-color">@{{ applicant }}</span> {{ data.department }}</p>
            <template v-if="kind === 'comment'">
                <b>{{ $L('评论内容') }}</b>
                <p>{{ data.comment_content }}</p>
            </template>
            <template v-else>
                <b>{{ $L('详情') }}</b>
                <p v-if="data.type">{{ $L('类型') }}：{{ $L(data.type) }}</p>
                <p v-if="data.start_time">{{ $L('开始时间') }}：{{ data.start_time }}{{ weekday(data.start_day_of_week) }}</p>
                <p v-if="data.end_time">{{ $L('结束时间') }}：{{ data.end_time }}{{ weekday(data.end_day_of_week) }}</p>
                <p v-if="data.description">{{ $L('事由') }}：{{ data.description }}</p>
            </template>
            <p v-if="image"><img :src="image.src" :style="{width: `${image.width}px`, height: `${image.height}px`}" class="max-w-full rounded-[6px]" alt=""></p>
        </div>
    </div>
</template>
