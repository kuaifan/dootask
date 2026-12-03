<script setup lang="ts">
/**
 * 全局搜索里的 AI 搜索（AI 可用时放在结果上方；会话用独立实例 useAiSearch，kind=compose、scope=search）
 * - 没输入：功能说明 + 示例（点示例直接搜；用过后收成一行，点「示例」再展开）、最近的 AI 搜索（点了填回关键词，可删）
 * - 有输入：「AI 搜索「…」」入口行（点击或在搜索框按 Tab 开始）；当前输入和搜过的内容一致时显示回答
 * - 输入和某条最近搜索一致时取回那次的会话；会话已失效时删掉该记录
 * - 回答：标题行点击收起 / 展开；模型（换了模型时图标变黄提示，回答出错时换模型直接重搜）、停止、重新搜索、继续追问（复制成和 AI 助手私聊里的新分段，在浮窗里打开）
 *
 * 事件：fill 把文字填回搜索框；showing 是否正在显示回答（搜索框据此隐藏空状态）；navigate 回答里点了链接 / 继续追问，由搜索框决定是否收起
 */
import {computed, ref, watch} from 'vue'
import {ChevronRight, CircleAlert, CircleStop, Cpu, MessageCircleMore, RotateCw, Sparkles, X} from 'lucide-vue-next'
import {ApiError, post} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L, languageName} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {idbGet, idbSet} from '@/storage/idb'
import DooIcon from '@/ui/DooIcon.vue'
import type {DropdownEntry} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {useAiSearch} from './agent'
import MatrixLoader from './MatrixLoader.vue'
import MessageParts from './MessageParts.vue'
import {useAiModelStore} from './models'
import {partsEmpty, type ConfirmPart} from './protocol'
import {historyTimeText, normalizeRecord, pushHistory, type AiSearchHistoryItem} from './search-history'

const {keyword, mobile = false} = defineProps<{
    keyword: string
    /** 手机搜索页：不提示 Tab，标题行操作只显示图标 */
    mobile?: boolean
}>()

const emit = defineEmits<{
    fill: [text: string]
    showing: [showing: boolean]
    navigate: [type: DootaskLinkType | 'assistant']
}>()

const search = useAiSearch()
const models = useAiModelStore()
const user = useUserStore()

/** 当前回答对应的搜索内容 */
const query = ref('')
const history = ref<AiSearchHistoryItem[]>([])
const used = ref(false)
const showExamples = ref(false)
const collapsed = ref(false)
const sending = ref(false)
const confirmingId = ref('')
const forking = ref(false)
/** 本次搜索所用模型 ID（取回的历史回答不知道用的哪个） */
const answerModel = ref('')
let modelMenuOpen = false
let modelMenuClosedAt = 0

const keywordText = computed(() => keyword.trim())
const showing = computed(() => !!query.value && keywordText.value === query.value)
const reply = computed(() => search.messages.findLast(message => message.role === 'assistant') ?? null)
const active = computed(() => sending.value || !!search.activeMessage)
const canFollowUp = computed(() => !!search.thread && !!reply.value && ['done', 'cancelled'].includes(reply.value.status))

/** 回答已结束（没出错）且换了模型 */
const stale = computed(() => {
    if (active.value || !reply.value || reply.value.status === 'error' || !answerModel.value || !models.selectedId) {
        return false
    }
    return answerModel.value !== models.selectedId
})

const staleTip = computed(() => {
    if (!stale.value) {
        return ''
    }
    const answer = models.groups.flatMap(group => group.options).find(option => option.id === answerModel.value)
    return $L('当前回答由「(*)」生成，点「重新搜索」用「(*)」重新搜索', answer?.label ?? answerModel.value, models.selected?.label ?? '')
})

const examples = computed(() => [
    $L('上周讨论过的登录问题'),
    $L('本周我负责的逾期任务'),
    $L('谁在跟进支付模块'),
    $L('最近分享过的设计稿'),
])

// 显示回答时还没有模型列表就拉一次，标题行才显示得出所选模型（如刷新后取回的回答）
watch(showing, value => {
    emit('showing', value)
    if (value && models.groups.length === 0 && !models.loading) {
        models.load().catch(() => undefined)
    }
}, {immediate: true})

// ==================== 本地记录 ====================

async function restore(userId: number) {
    query.value = ''
    history.value = []
    used.value = false
    const record = normalizeRecord((await idbGet('aiSearch').catch(() => undefined))?.[userId])
    if (userId === user.userId) {
        used.value = record.used
        history.value = record.history
    }
}

watch(() => user.userId, userId => void restore(userId), {immediate: true})

async function persist() {
    const userId = user.userId
    const data = await idbGet('aiSearch').catch(() => undefined) ?? {}
    data[userId] = {used: used.value, history: history.value}
    await idbSet('aiSearch', data)
}

function removeHistory(id: number) {
    history.value = history.value.filter(item => item.id !== id)
    void persist()
}

/** 取回一次搜索的会话；会话已删除或失效时删掉该记录 */
async function load(item: AiSearchHistoryItem) {
    if (sending.value) {
        return
    }
    query.value = item.keyword
    if (search.thread?.id === item.id) {
        return
    }
    answerModel.value = ''
    search.open('compose', 'search', '')
    await search.loadThread(item.id)
    if (query.value !== item.keyword || sending.value) {
        return
    }
    if (search.thread?.id !== item.id) {
        query.value = ''
        removeHistory(item.id)
    }
}

watch(keywordText, text => {
    collapsed.value = false
    const item = history.value.find(old => old.keyword === text)
    if (item && text !== query.value) {
        void load(item)
    }
})

// ==================== 搜索 ====================

async function run(text: string) {
    if (!text || sending.value) {
        return
    }
    if (search.activeMessage) {
        search.stop().catch(() => undefined)
    }
    query.value = text
    collapsed.value = false
    sending.value = true
    search.open('compose', 'search', '')
    try {
        await models.load()
        const model = models.selected
        if (!model) {
            query.value = ''
            toast.warning($L('暂无可用模型'))
            return
        }
        answerModel.value = model.id
        await search.send({model_type: model.type, model_name: model.value, text, locale: languageName})
        used.value = true
        if (query.value === text && search.thread) {
            history.value = pushHistory(history.value, {id: search.thread.id, keyword: text, time: dayjs().unix()})
        }
        void persist()
    } catch (error) {
        if (query.value === text) {
            query.value = ''
        }
        toastError(error, $L('搜索失败'))
    } finally {
        sending.value = false
    }
}

/** 搜当前输入（入口行、搜索框按 Tab）；已经是这次的回答时不重复 */
function trigger() {
    if (keywordText.value && keywordText.value !== query.value) {
        void run(keywordText.value)
    }
}

function onExample(text: string) {
    emit('fill', text)
    void run(text)
}

async function stop() {
    try {
        await search.stop()
    } catch (error) {
        toastError(error, $L('停止失败'))
    }
}

async function confirm(part: ConfirmPart, approved: boolean) {
    if (confirmingId.value || !reply.value) {
        return
    }
    confirmingId.value = part.id
    try {
        await search.resume(reply.value.id, part.id, approved)
    } catch (error) {
        toastError(error, $L('操作失败'))
    } finally {
        confirmingId.value = ''
    }
}

/** 继续追问：复制成和 AI 助手私聊里的新分段，在浮窗里打开 */
async function followUp() {
    if (forking.value || !search.thread) {
        return
    }
    forking.value = true
    try {
        const {data} = await post<{id: number}>('assistant/chat/fork', {conversation_id: search.thread.id})
        emit('navigate', 'assistant')
        runCommand('ai.open', {sessionId: data.id})
    } catch (error) {
        toastError(error, $L('操作失败'))
    } finally {
        forking.value = false
    }
}

function toastError(error: unknown, fallback: string) {
    if (error instanceof ApiError) {
        toastApiError(error)
    } else {
        toast.error(fallback)
    }
}

function beforeNavigate(type: DootaskLinkType) {
    emit('navigate', type)
}

// ==================== 模型 ====================

async function openModels(event: MouseEvent) {
    const target = event.currentTarget as Element
    if (models.groups.length === 0) {
        try {
            await models.load()
        } catch (error) {
            toastError(error, $L('获取模型列表失败'))
            return
        }
    } else {
        models.load().catch(() => undefined)
    }
    const items: DropdownEntry[] = []
    models.groups.forEach((group, index) => {
        items.push({group: group.label, divided: index > 0})
        for (const option of group.options) {
            items.push({label: option.label, command: option.id, checked: option.id === models.selectedId})
        }
    })
    if (items.length === 0) {
        items.push({label: $L('暂无可用模型'), command: '', disabled: true})
    }
    openMenu({
        target,
        items,
        placement: 'bottom-end',
        onSelect: item => selectModel(String(item.command)),
        onOpenChange: open => {
            modelMenuOpen = open
            if (!open) {
                modelMenuClosedAt = Date.now()
            }
        },
    })
}

/** 换模型：回答出错时直接用新模型重搜；其他情况由模型图标提示 */
function selectModel(id: string) {
    if (!id || id === models.selectedId) {
        return
    }
    models.select(id)
    if (query.value && !active.value && reply.value?.status === 'error') {
        void run(query.value)
    }
}

/** 点标题行收起 / 展开；模型菜单开着（或刚因这次点击关掉）时不切换 */
function toggleCollapsed() {
    if (modelMenuOpen || Date.now() - modelMenuClosedAt < 300) {
        return
    }
    collapsed.value = !collapsed.value
}

/** 标题行的操作离开时固定在原位淡出，其余操作平滑补位 */
function pinLeaving(el: Element) {
    const node = el as HTMLElement
    node.style.left = `${node.offsetLeft}px`
    node.style.top = `${node.offsetTop}px`
    node.style.width = `${node.offsetWidth}px`
}

defineExpose({trigger})
</script>

<template>
    <div class="p-2.5 pb-0 last:pb-3">
        <!-- 没输入：功能说明（用过后收成一行）+ 最近的 AI 搜索 -->
        <template v-if="!keywordText">
            <div v-if="!used || showExamples" class="rounded-[10px] bg-linear-135 from-primary/10 to-info/7 p-4">
                <div class="flex items-center gap-1.5 leading-5.5 font-medium">
                    <DooIcon :icon="Sparkles" class="text-[16px] text-primary" />
                    <span>{{ $L('不知道关键词？直接问 AI') }}</span>
                </div>
                <div class="mt-1 mb-3 text-xs leading-relaxed text-text-3">
                    <template v-if="mobile">{{ $L('用一句话描述要找的东西，AI 会跨任务、项目、消息、文件、联系人帮你找并整理。输入后点「AI 搜索」行开始。') }}</template>
                    <template v-else>{{ $L('用一句话描述要找的东西，AI 会跨任务、项目、消息、文件、联系人帮你找并整理。输入后按 Tab 或点「AI 搜索」行开始。') }}</template>
                </div>
                <div class="flex flex-wrap gap-2">
                    <button
                        v-for="text in examples"
                        :key="text"
                        type="button"
                        class="cursor-pointer rounded-[14px] border border-primary/35 bg-surface px-3 py-1 text-[13px] leading-5 transition-colors duration-200 hover:border-primary hover:text-primary"
                        @click="onExample(text)"
                    >
                        {{ text }}
                    </button>
                </div>
            </div>
            <div v-else class="flex items-center gap-1.5 px-1.5 py-1 text-xs leading-5 text-text-3">
                <DooIcon :icon="Sparkles" class="text-[16px] text-primary" />
                <span>{{ mobile ? $L('用一句话描述，让 AI 帮你找') : $L('用一句话描述，按 Tab 让 AI 帮你找') }}</span>
                <button type="button" class="ml-0.5 cursor-pointer text-primary" @click="showExamples = true">{{ $L('示例') }}</button>
            </div>
            <div v-if="history.length" class="mt-2">
                <div class="px-1.5 py-1 text-xs text-text-3">{{ $L('最近的 AI 搜索') }}</div>
                <div
                    v-for="item in history"
                    :key="item.id"
                    class="group/recent flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 pointer-coarse:pr-0 [@media(hover:hover)]:hover:bg-fill-hover"
                    @click="emit('fill', item.keyword)"
                >
                    <DooIcon :icon="Sparkles" class="shrink-0 text-[16px] text-primary" />
                    <span class="min-w-0 flex-1 truncate">{{ item.keyword }}</span>
                    <span class="shrink-0 text-xs text-text-3 [@media(hover:hover)]:group-hover/recent:hidden">{{ historyTimeText(item.time) }}</span>
                    <button
                        type="button"
                        class="hidden shrink-0 cursor-pointer items-center justify-center text-xs text-text-3 hover:text-text-2 pointer-coarse:-my-1.5 pointer-coarse:flex pointer-coarse:size-8 [@media(hover:hover)]:group-hover/recent:flex"
                        :title="$L('删除')"
                        :aria-label="$L('删除')"
                        @click.stop="removeHistory(item.id)"
                    >
                        <DooIcon :icon="X" />
                    </button>
                </div>
            </div>
        </template>

        <!-- 当前输入还没搜过：入口行 -->
        <div
            v-else-if="!showing"
            class="flex cursor-pointer items-center gap-2.5 rounded-lg bg-linear-90 from-primary/10 to-info/8 px-3 py-2.5 transition-shadow duration-200 hover:inset-ring-[1.5px] hover:inset-ring-primary/60"
            @click="trigger"
        >
            <DooIcon :icon="Sparkles" class="shrink-0 text-[16px] text-primary" />
            <div class="min-w-0 flex-1">
                <div class="truncate">{{ $L('AI 搜索「(*)」', keywordText) }}</div>
                <div class="truncate text-xs text-text-3">{{ $L('用自然语言描述，AI 会跨任务、消息、文件帮你找并整理') }}</div>
            </div>
            <kbd v-if="!mobile" class="shrink-0 rounded border border-b-2 border-border px-1.5 font-sans text-[11px] leading-4 text-text-3">Tab</kbd>
        </div>

        <!-- 回答 -->
        <div v-else class="rounded-[10px] bg-fill">
            <div
                class="flex cursor-pointer items-center text-[13px] leading-5 select-none"
                :class="[mobile ? 'gap-4 p-3' : 'gap-2.5 px-3 py-2', !collapsed && 'border-b border-separator']"
                @click="toggleCollapsed"
            >
                <DooIcon :icon="Sparkles" class="-mr-1 shrink-0 text-[16px] text-primary" />
                <span class="min-w-0 flex-1 truncate text-text-2" :class="mobile && 'mr-1'">{{ $L('AI 搜索「(*)」', query) }}</span>
                <TransitionGroup
                    tag="div"
                    class="relative flex shrink-0 items-center gap-[inherit]"
                    enter-from-class="opacity-0 translate-x-4"
                    leave-to-class="opacity-0 translate-x-4"
                    enter-active-class="transition duration-200"
                    leave-active-class="absolute transition duration-200"
                    move-class="transition duration-200"
                    @before-leave="pinLeaving"
                >
                    <button
                        v-if="!collapsed"
                        key="model"
                        v-tooltip="{content: staleTip, disabled: !stale}"
                        type="button"
                        class="flex shrink-0 cursor-pointer items-center gap-1 text-text-3 transition-colors duration-200"
                        :class="mobile ? 'text-[16px]' : 'max-w-40 hover:text-primary'"
                        :aria-label="$L('选择模型')"
                        @click.stop="openModels"
                    >
                        <DooIcon :icon="stale ? CircleAlert : Cpu" class="shrink-0" :class="[!mobile && 'text-[14px]', stale && 'text-warning']" />
                        <span v-if="!mobile" class="truncate">{{ models.selected?.label || (models.loading ? $L('加载中...') : $L('选择模型')) }}</span>
                    </button>
                    <button
                        v-if="active"
                        key="stop"
                        type="button"
                        class="flex shrink-0 cursor-pointer items-center gap-1 text-text-3 hover:opacity-80"
                        :title="$L('停止')"
                        @click.stop="stop"
                    >
                        <DooIcon :icon="CircleStop" :class="mobile ? '-m-[1.5px] text-[19px]' : '-m-[1.25px] text-[16.5px]'" />
                        <span v-if="!mobile">{{ $L('停止') }}</span>
                    </button>
                    <button
                        v-if="!active && !collapsed"
                        key="redo"
                        type="button"
                        class="flex shrink-0 cursor-pointer items-center gap-1 text-text-3 hover:opacity-80"
                        :title="$L('重新搜索')"
                        @click.stop="run(query)"
                    >
                        <DooIcon :icon="RotateCw" :class="mobile ? 'text-[16px]' : 'text-[14px]'" />
                        <span v-if="!mobile">{{ $L('重新搜索') }}</span>
                    </button>
                    <button
                        v-if="!active && !collapsed && canFollowUp"
                        key="follow"
                        type="button"
                        class="flex shrink-0 cursor-pointer items-center gap-1 text-primary hover:opacity-80"
                        :title="$L('继续追问')"
                        @click.stop="followUp"
                    >
                        <DooIcon :icon="MessageCircleMore" :class="mobile ? 'text-[16px]' : 'text-[14px]'" />
                        <span v-if="!mobile">{{ $L('继续追问') }}</span>
                    </button>
                    <span key="toggle" class="flex shrink-0 items-center text-text-3" :title="collapsed ? $L('展开') : $L('收起')">
                        <DooIcon :icon="ChevronRight" class="transition-transform duration-200" :class="[mobile ? 'text-[16px]' : 'text-[14px]', !collapsed && 'rotate-90']" />
                    </span>
                </TransitionGroup>
            </div>
            <div v-if="!collapsed" class="overflow-hidden px-3 pt-2.5 pb-3">
                <div v-if="!reply" class="text-[13px] leading-5 text-text-3">
                    <span v-if="search.threadLoading" class="text-text-2">{{ $L('加载中...') }}</span>
                    <span v-else-if="sending" class="flex items-center gap-1.5 text-text-2">
                        <MatrixLoader />
                        {{ $L('正在处理...') }}
                    </span>
                    <span v-else>{{ $L('暂无结果') }}</span>
                </div>
                <template v-else>
                    <MessageParts
                        v-if="!partsEmpty(reply.parts)"
                        :parts="reply.parts"
                        :live="active"
                        :can-confirm="true"
                        :confirming="confirmingId"
                        :card-context="{messageId: reply.id, canAct: true}"
                        :before-navigate="beforeNavigate"
                        @confirm="confirm"
                    />
                    <div v-if="active" class="flex items-center gap-1.5 text-[13px] leading-5 text-text-2 not-first:mt-2">
                        <MatrixLoader />
                        {{ reply.status === 'waiting_confirm' ? $L('等待确认') : $L('正在处理...') }}
                    </div>
                    <div v-else-if="reply.status === 'error'" class="text-[13px] leading-5 text-danger not-first:mt-2">
                        <span>{{ reply.error || $L('搜索失败') }}</span>
                        <button type="button" class="ml-2 cursor-pointer text-primary" @click="run(query)">{{ $L('重试') }}</button>
                    </div>
                    <div v-else-if="reply.status === 'cancelled'" class="text-[13px] leading-5 text-text-3 not-first:mt-2">{{ $L('已停止') }}</div>
                </template>
            </div>
        </div>
    </div>
</template>
