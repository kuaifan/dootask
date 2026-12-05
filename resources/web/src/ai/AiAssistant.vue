<script setup lang="ts">
/**
 * AI 助手宿主（App 里登录且 AI 可用时挂载）：
 * - ai.open：浮窗对话（全局入口：新建菜单、Ctrl+I；可带分段 ID）；App 竖屏时改开原生 AI 助手页
 *   浮窗就是和 AI 助手的私聊：每段对话是私聊里的一个分段，两边互通；模型按私聊记住（useAssistantModelStore），看着分段时记为已读
 * - ai.assistant：其他领域打开助手（生成类弹窗：新建项目 / 任务、聊天输入、汇报整理、汇报分析）；App 竖屏时生成类改开原生弹窗
 * - 发送：对话类带页面上下文（用户可移除，换页面后恢复）；生成类带 onBeforeSend 折叠成的补充设定，留空提交发"请直接生成"
 * - 图片：输入区选择 / 粘贴，或拖进窗口；发送前逐张上传
 * - 浮窗对话：标题栏有历史分段菜单；回复里的链接、卡片跳转前先让窗口让路（prepareForNavigate）
 * - autoSubmit：模型、会话都就绪且会话还没有消息时自动发一次
 * - 应用：调用 onApply，成功（Promise 完成）后关闭，失败提示并留着
 * - 浮动按钮（FloatButton）：助手没打开、且用户没在 ai 插件里关掉（float-visible）时显示；App 竖屏时由原生画（与原生 AI 助手页同在安装包里），网页不画
 */
import {computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {useEventListener} from '@vueuse/core'
import {Image as ImageIcon, Plus} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {$L, languageName} from '@/i18n'
import {openNativeGenerate} from '@/shared-webview/ai-generate'
import {shellOpenNative, shellYieldsTo} from '@/shared-webview/shell'
import {registerCommand, runCommand} from '@/shell/commands'
import DooIcon from '@/ui/DooIcon.vue'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {useAiAgent, type AiChatMessage, type AiFeedback, type AiTurn} from './agent'
import {useAssistantModelStore} from './assistant-models'
import type {AiAssistantRequest} from './assistant'
import AssistantComposer, {type ComposerContext} from './AssistantComposer.vue'
import AssistantMessages from './AssistantMessages.vue'
import AssistantWelcome from './AssistantWelcome.vue'
import AssistantWindow from './AssistantWindow.vue'
import FloatButton from './FloatButton.vue'
import {floatButtonVisible} from './float-visible'
import {buildComposeSystem, COMPOSE_SCOPES, composeInput, emptyComposeText, turnResult} from './compose'
import HistoryMenu from './HistoryMenu.vue'
import {uploadImages} from './images'
import {useAiModelStore} from './models'
import {pageContextLabel, pageContextOf, pageContextPayload, pageContextType} from './page-context'
import type {ConfirmPart} from './protocol'
import {promptSceneOf} from './welcome-prompts'

const agent = useAiAgent()
const composeModels = useAiModelStore()
const chatModels = useAssistantModelStore()
const route = useRoute()
const floatVisible = floatButtonVisible()
const touch = useTouch()

const open = ref(false)
const request = shallowRef<AiAssistantRequest>({sessionKey: 'global'})
const text = ref('')
const images = ref<string[]>([])
const sending = ref(false)
const pendingAutoSubmit = ref(false)
const contextAttached = ref(true)
const confirmingId = ref('')
const dragging = ref(0)

const windowRef = useTemplateRef<InstanceType<typeof AssistantWindow>>('windowRef')
const composer = useTemplateRef<InstanceType<typeof AssistantComposer>>('composer')
const list = useTemplateRef<InstanceType<typeof AssistantMessages>>('list')

const mode = computed(() => request.value.displayMode ?? 'modal')
const compose = computed(() => request.value.sessionKey in COMPOSE_SCOPES)
const models = computed(() => compose.value ? composeModels : chatModels)
const busy = computed(() => sending.value || !!agent.activeMessage)
const empty = computed(() => agent.turns.length === 0)

const pageContext = computed(() => open.value && mode.value === 'chat' ? pageContextOf(route) : null)
const shownContext = computed(() => contextAttached.value ? pageContext.value : null)
const composerContext = computed<ComposerContext | null>(() => {
    const context = pageContext.value
    return context ? {label: pageContextLabel(context), type: pageContextType(context)} : null
})
const scene = computed(() => promptSceneOf(route))

// 换了页面，重新附带
watch(() => pageContext.value?.key, () => {
    contextAttached.value = true
})

const placeholder = computed(() => request.value.placeholder || (compose.value ? $L('补充说明（可留空）') : $L('有什么可以帮你的？')))

// ==================== 打开 ====================

let openSeq = 0

async function show(next: AiAssistantRequest) {
    const seq = ++openSeq
    // 浮窗和弹窗互换时先关掉旧的
    if (open.value && (next.displayMode ?? 'modal') !== mode.value) {
        open.value = false
        await new Promise(resolve => setTimeout(resolve, 50))
        if (seq !== openSeq) {
            return
        }
    }
    request.value = next
    text.value = next.prompt ?? ''
    images.value = []
    contextAttached.value = true
    const scope = COMPOSE_SCOPES[next.sessionKey] ?? ''
    agent.open(scope ? 'compose' : 'chat', scope, scope && next.sessionRef ? String(next.sessionRef) : '', scope ? 0 : next.sessionId ?? 0)
    open.value = true
    pendingAutoSubmit.value = !!next.autoSubmit
    if (scope) {
        try {
            await composeModels.load()
        } catch {
            if (seq === openSeq) {
                void dialog.error($L('获取模型列表失败'))
                open.value = false
            }
            return
        }
    } else {
        // 第一次打开时私聊 ID 随会话一起回来，见下面的 watch
        void chatModels.load(agent.dialogId)
    }
    if (seq !== openSeq) {
        return
    }
    tryAutoSubmit()
    if (!touch.value) {
        await nextTick()
        composer.value?.focus()
    }
}

watch(() => agent.dialogId, id => {
    if (id && open.value && !compose.value) {
        void chatModels.load(id)
    }
})

// 浮窗看着分段时记为已读
watch(() => open.value && !compose.value, value => agent.setViewing(value), {immediate: true})

onScopeDispose(registerCommand('ai.open', arg => {
    // App 竖屏时打开原生 AI 助手
    if (shellOpenNative('aiAssistant', arg?.sessionId ? {sessionId: arg.sessionId} : {})) {
        return
    }
    void show({
        displayMode: 'chat',
        sessionKey: 'global',
        showApplyButton: false,
        sessionId: arg?.sessionId,
        prompt: arg?.prompt,
        autoSubmit: !!arg?.prompt && arg.send === true,
    })
}))

onScopeDispose(registerCommand('ai.assistant', arg => {
    // App 竖屏时生成类场景改开原生弹窗
    if (openNativeGenerate(arg)) {
        return
    }
    void show(arg)
}))

// 全局快捷键 Ctrl / ⌘ + I：挂在宿主组件里，主窗口与独立子窗口（/single/*）都能响应
useEventListener(document, 'keydown', event => {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.code === 'KeyI' && !event.defaultPrevented) {
        event.preventDefault()
        runCommand('ai.open')
    }
})

const applied = ref(false)
let pendingAfterApply: (() => void) | null = null

watch(open, value => {
    if (value) {
        applied.value = false
        pendingAfterApply = null
    } else {
        pendingAutoSubmit.value = false
    }
})

function onWindowClosed() {
    const after = pendingAfterApply
    pendingAfterApply = null
    applied.value = false
    if (after) {
        void nextTick(after)
    }
}

// ==================== 自动提交 ====================

function tryAutoSubmit() {
    if (!pendingAutoSubmit.value || !open.value) {
        return
    }
    if (models.value.loading || (compose.value && !composeModels.selected) || agent.threadLoading || busy.value) {
        return
    }
    pendingAutoSubmit.value = false
    if (!compose.value || agent.messages.length === 0) {
        void submit()
    }
}

watch(() => [models.value.loading, models.value.selectedId, agent.threadLoading, busy.value], tryAutoSubmit)

// ==================== 发送 ====================

function sendFailed(error: unknown) {
    if (error instanceof ApiError) {
        toastApiError(error)
    } else {
        console.warn(error)
        toast.error($L('发送失败'))
    }
}

/** 生成类要先选模型；浮窗的模型由服务端按私聊定 */
function composeModel() {
    const model = composeModels.selected
    if (!model) {
        toast.warning($L('请选择模型'))
    }
    return model
}

async function submit() {
    if (busy.value) {
        return
    }
    const input = text.value.trim()
    if (!input && !compose.value && images.value.length === 0) {
        return
    }
    const model = compose.value ? composeModel() : null
    if (compose.value && !model) {
        return
    }
    sending.value = true
    try {
        const uploaded = images.value.length ? await uploadImages(images.value) : undefined
        if (!model) {
            await chatModels.saved()
        }
        await agent.send(model
            ? {
                    model_type: model.type,
                    model_name: model.value,
                    text: input || emptyComposeText(),
                    images: uploaded,
                    locale: languageName,
                    system: buildComposeSystem(request.value.onBeforeSend, input) || undefined,
                }
            : {
                    text: input,
                    images: uploaded,
                    locale: languageName,
                    page_context: shownContext.value ? pageContextPayload(shownContext.value) : undefined,
                })
        composer.value?.sent(input)
        await nextTick()
        list.value?.scrollToBottom()
    } catch (error) {
        sendFailed(error)
    } finally {
        sending.value = false
    }
}

/** 重新生成（text 有值时是改了问题再发） */
async function regenerate(turn: AiTurn, edited?: string) {
    // 浮窗按回复重新生成；生成类的回复还没建出来时可以按问题
    const message = compose.value ? turn.assistant ?? turn.user : turn.assistant
    if (busy.value || !message) {
        return
    }
    const model = compose.value ? composeModel() : null
    if (compose.value && !model) {
        return
    }
    sending.value = true
    try {
        if (!model) {
            await chatModels.saved()
        }
        await agent.regenerate({
            message_id: message.id,
            locale: languageName,
            text: edited,
            ...model
                ? {
                        model_type: model.type,
                        model_name: model.value,
                        system: buildComposeSystem(request.value.onBeforeSend, edited ?? composeInput(turn.user)) || undefined,
                    }
                : {},
        })
        await nextTick()
        list.value?.scrollToBottom()
    } catch (error) {
        sendFailed(error)
    } finally {
        sending.value = false
    }
}

function stop() {
    void agent.stop()
}

// ==================== 展示与应用 ====================

/** 生成类的 onRender 给出的展示文本，没有时按回复原文显示 */
function displayText(turn: AiTurn): string | null {
    const hook = request.value.onRender
    if (!hook || !turn.assistant) {
        return null
    }
    try {
        return hook(turnResult(turn, composeModels.typeOf)) ?? null
    } catch (error) {
        console.warn('[AIAssistant] onRender error:', error)
        return null
    }
}

async function confirm(message: AiChatMessage, part: ConfirmPart, approved: boolean) {
    if (confirmingId.value) {
        return
    }
    confirmingId.value = part.id
    try {
        await agent.resume(message.id, part.id, approved)
    } catch (error) {
        sendFailed(error)
    } finally {
        confirmingId.value = ''
    }
}

function feedback(message: AiChatMessage, value: AiFeedback, reason?: string) {
    void agent.feedback(message, value, reason)
}

async function apply(turn: AiTurn) {
    const reply = turn.assistant
    if (!reply || reply.applyLoading) {
        return
    }
    const result = turnResult(turn, composeModels.typeOf)
    if (!result.rawOutput) {
        toast.warning($L('暂无可用内容'))
        return
    }
    const hook = request.value.onApply
    if (!hook) {
        open.value = false
        return
    }
    agent.patch(reply.id, {applyLoading: true})
    try {
        if (await hook(result) === false) {
            return
        }
        pendingAfterApply = request.value.onAfterApply ?? null
        applied.value = !!pendingAfterApply
        open.value = false
    } catch (error) {
        if (!(error instanceof ApiError && error.handled)) {
            void dialog.error(error instanceof Error && error.message ? error.message : $L('应用失败'))
        }
    } finally {
        agent.patch(reply.id, {applyLoading: false})
    }
}

function newSession() {
    agent.newSession()
    text.value = ''
    images.value = []
    if (!touch.value) {
        composer.value?.focus()
    }
}

/** 点建议：填进输入框；触屏上不聚焦，免得弹出键盘挡住内容，用户确认后自己点输入框或直接发送 */
function pickPrompt(prompt: string) {
    text.value = prompt
    if (!touch.value) {
        composer.value?.focus()
    }
}

// ==================== 拖放图片 ====================

function onDragEnter(event: DragEvent) {
    if (event.dataTransfer?.types.includes('Files')) {
        dragging.value++
    }
}

function onDragLeave() {
    dragging.value = Math.max(0, dragging.value - 1)
}

function onDrop(event: DragEvent) {
    dragging.value = 0
    void composer.value?.addImages(Array.from(event.dataTransfer?.files ?? []))
}

const title = computed(() => request.value.title || $L('AI 助手'))
const showApply = computed(() => request.value.showApplyButton !== false)
const applyText = computed(() => request.value.applyButtonText || $L('应用此内容'))
/** 有正在进行的会话才能开新会话 */
const showNewSession = computed(() => !busy.value && !empty.value)

function prepareForNavigate() {
    windowRef.value?.prepareForNavigate()
}

defineExpose({
    prepareForNavigate,
})
</script>

<template>
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-200" leave-active-class="transition-opacity duration-200">
        <FloatButton v-show="!open && floatVisible && route.name !== 'login' && !shellYieldsTo('aiAssistant')" />
    </Transition>
    <AssistantWindow
        ref="windowRef"
        v-model:open="open"
        :mode="mode"
        :title="title"
        :wide="!empty"
        :restore-focus="!applied"
        @closed="onWindowClosed"
    >
        <template #actions>
            <HistoryMenu v-if="mode === 'chat'" />
            <button
                v-if="showNewSession"
                type="button"
                class="flex size-7 cursor-pointer items-center justify-center rounded-md text-[18px] text-text-3 transition-colors hover:bg-fill hover:text-text-2"
                :aria-label="$L('新会话')"
                :title="$L('新会话')"
                @click="newSession"
            >
                <DooIcon :icon="Plus" />
            </button>
        </template>
        <template #default="{sheet}">
            <div
                class="relative flex min-h-0 flex-1 flex-col"
                @dragenter.prevent="onDragEnter"
                @dragover.prevent
                @dragleave="onDragLeave"
                @drop.prevent="onDrop"
            >
                <AssistantMessages
                    ref="list"
                    :turns="agent.turns"
                    :busy="busy"
                    :skeleton="mode === 'chat' && agent.threadLoading"
                    :has-more="agent.hasMore"
                    :loading-more="agent.loadingMore"
                    :on-load-more="agent.loadMore"
                    :confirming-id="confirmingId"
                    :show-apply="showApply"
                    :apply-text="applyText"
                    :display-text="displayText"
                    :model-label="models.labelOf"
                    :dialog-messages="!compose"
                    :before-navigate="prepareForNavigate"
                    :flush="mode === 'modal'"
                    :class="mode === 'modal' && (empty ? 'hidden' : 'max-h-[min(60vh,560px)] flex-none')"
                    @edit="(turn, value) => regenerate(turn, value)"
                    @regenerate="turn => regenerate(turn)"
                    @apply="apply"
                    @confirm="confirm"
                    @feedback="feedback"
                >
                    <template #empty>
                        <AssistantWelcome v-if="mode === 'chat' && empty && !agent.threadLoading" :scene="scene" @pick="pickPrompt" />
                    </template>
                </AssistantMessages>
                <AssistantComposer
                    ref="composer"
                    v-model="text"
                    v-model:images="images"
                    v-model:context-attached="contextAttached"
                    :models="models"
                    :mode="compose ? undefined : chatModels.modePicker"
                    :placeholder="placeholder"
                    :busy="!!agent.activeMessage"
                    :sending="sending"
                    :context="composerContext"
                    :chat="mode === 'chat'"
                    :safe-bottom="sheet"
                    :spaced="mode === 'modal' && !empty"
                    @send="submit"
                    @stop="stop"
                />
                <div
                    v-if="dragging"
                    class="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-primary bg-surface/90 text-sm text-primary-text"
                >
                    <DooIcon :icon="ImageIcon" class="text-[32px]" />
                    {{ $L('松开以上传图片') }}
                </div>
            </div>
        </template>
    </AssistantWindow>
</template>
