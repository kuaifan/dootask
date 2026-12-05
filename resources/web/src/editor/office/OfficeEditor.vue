<script setup lang="ts">
/**
 * Office 编辑器（OnlyOffice，脚本由站点 office/ 提供）：铺满父元素
 * - 加载 api.js 失败显示"组件加载失败！"
 * - 配置（见 office.ts）先交给 file/office/token 签名再创建编辑器；接口 404 时提示服务器版本过低
 * - 没登录时用 IDB 里的访客编号（没有就随机生成）；查看模式禁止下载
 * - 文档地址、标识、模式变了重新创建
 */
import {computed, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {notifyEditorSelectionChange, type DraftApplyMode, type EditorSelection} from '@/ai/editor-bridge'
import {triggerSelectionAiAction} from '@/ai/editor-menu'
import SelectionAiBar, {type SelectionAiAction, type SelectionAnchor} from '@/ai/SelectionAiBar.vue'
import {ApiError, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L, languageName} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {isElectron} from '@/platform/env'
import {apiUrl, originUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {idbGet, idbSet} from '@/storage/idb'
import {themeName} from '@/system/theme'
import {dialog} from '@/ui/dialog'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {loadScript} from '@/utils/load-script'
import {officeConfig, type OfficeSource, type OfficeUser} from './office'

interface DocEditor {
    destroyEditor(): void
    setUsers?(payload: {c: string, users: OfficeUser[]}): void
}

declare global {
    interface Window {
        DocsAPI?: {DocEditor: new (id: string, config: Record<string, unknown>) => DocEditor}
    }
}

declare module '@/storage/idb' {
    interface IdbSchema {
        /** OnlyOffice 访客编号（没登录时查看文件用） */
        officeViewer: number
    }
}

const BRIDGE_SOURCE = 'dootask-office-ai'
const RPC_TIMEOUT_MS = 12000

const source = defineProps<OfficeSource>()

const user = useUserStore()
const userBasic = useUserBasicStore()
const microApps = useMicroAppStore()
const container = useTemplateRef<HTMLElement>('container')
const loading = ref(0)
const failed = ref(false)
const bridgeReady = ref(false)
const bridgeEditorType = ref<'word' | 'cell' | 'slide' | ''>('')
const selection = ref<EditorSelection | undefined>(undefined)
const visibleExcerpt = ref<string | undefined>(undefined)
const selectionAnchor = ref<SelectionAnchor | null>(null)
let selectionPollTimer: ReturnType<typeof setTimeout> | null = null

interface PendingRpc {
    resolve: (value: Record<string, unknown>) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
}

let editor: DocEditor | null = null
let requestKey = 0
let placeholderSeq = 0
let pluginWindow: Window | null = null
let pluginOrigin = ''
let bridgeToken = ''
let rpcSeq = 0
const pendingRpcs = new Map<string, PendingRpc>()

function expectedPluginOrigin(): string {
    try {
        return new URL(apiUrl('../ai/assets/office-ai-bridge/config.json'), window.location.href).origin
    } catch {
        return window.location.origin
    }
}

function makeToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function belongsToThisEditor(win: Window): boolean {
    const frame = container.value?.querySelector<HTMLIFrameElement>('iframe[name="frameEditor"]')
    const frameWin = frame?.contentWindow
    if (!frameWin) {
        return false
    }
    try {
        return win.parent === frameWin
    } catch {
        // Cross-origin frame (e.g. Electron): accept if not yet bound to another window
        return !pluginWindow || pluginWindow === win
    }
}

function resetBridge() {
    for (const pending of pendingRpcs.values()) {
        clearTimeout(pending.timer)
        pending.reject(new Error('Office 编辑器已重新加载'))
    }
    pendingRpcs.clear()
    pluginWindow = null
    pluginOrigin = ''
    bridgeToken = ''
    bridgeReady.value = false
    bridgeEditorType.value = ''
    clearSelectionAnchor()
    if (selection.value) {
        selection.value = undefined
        notifyEditorSelectionChange()
    }
    visibleExcerpt.value = undefined
}

function clearSelectionAnchor() {
    if (selectionPollTimer) {
        clearTimeout(selectionPollTimer)
        selectionPollTimer = null
    }
    selectionAnchor.value = null
}

function requestImmediateSelectionPoll() {
    if (!bridgeReady.value || !pluginWindow || !bridgeToken) {
        return
    }
    pluginWindow.postMessage({
        source: BRIDGE_SOURCE,
        token: bridgeToken,
        action: 'poll_selection',
    }, pluginOrigin || expectedPluginOrigin())
}

const floatActions = computed<SelectionAiAction[]>(() => {
    const canEdit = source.callbackId !== undefined
    const type = bridgeEditorType.value
    const items: SelectionAiAction[] = [{id: 'ask', label: $L('问 AI')}]
    if (type === 'word') {
        if (canEdit) {
            items.push(
                {
                    id: 'polish',
                    label: $L('润色改写'),
                    prompt: '请直接在这个打开的 Word 文档中，用修订模式（review=true）把当前选中的内容润色改写得更专业、清晰流畅。',
                    autoSend: true,
                },
                {
                    id: 'shorten',
                    label: $L('精简提炼'),
                    prompt: '请直接在这个打开的 Word 文档中，用修订模式把当前选中的内容精简提炼，保留关键信息并去掉冗余表述。',
                    autoSend: true,
                },
            )
        }
        items.push({
            id: 'translate',
            label: $L('翻译'),
            prompt: '请把当前选中的内容做中英互译（中文译成地道英文，英文译成自然简体中文），并给出清晰译文。',
            autoSend: true,
        })
    } else if (type === 'cell') {
        if (canEdit) {
            items.push({
                id: 'beautify',
                label: $L('美化表格'),
                prompt: '请不要关闭当前 Excel，直接用 excel_format_table 对当前选区或表格做蓝色主题美化（表头配色、斑马纹、边框、自动列宽）。',
                autoSend: true,
            })
        }
        items.push({
            id: 'analyze',
            label: $L('分析数据'),
            prompt: '请读取并分析当前 Excel 选区与活动工作表数据，提炼核心结论、趋势变化和异常点。',
            autoSend: true,
        })
        if (canEdit) {
            items.push({
                id: 'chart',
                label: $L('插入图表'),
                prompt: '请不要关闭当前 Excel，直接用 excel_add_chart 基于当前选区数据插入一个最合适的原生图表并加上清晰标题。',
                autoSend: true,
            })
        }
    } else if (type === 'slide') {
        if (canEdit) {
            items.push({
                id: 'polish',
                label: $L('优化文案'),
                prompt: '请查看当前 PPT 这一页及选中内容，直接用 ppt_update_slide 把文案优化得更精炼有力、适合演示汇报。',
                autoSend: true,
            })
        }
        items.push({
            id: 'translate',
            label: $L('翻译'),
            prompt: '请把当前选中的 PPT 内容做中英互译，并给出自然清晰的译文。',
            autoSend: true,
        })
    }
    return items
})

const floatBarVisible = computed(() =>
    microApps.assistantVisible
    && bridgeReady.value
    && selectionAnchor.value !== null
    && Boolean(selection.value?.text),
)

function triggerFloatAction(item: SelectionAiAction) {
    clearSelectionAnchor()
    triggerSelectionAiAction(item)
}

function normalizeSelection(raw: unknown): EditorSelection | undefined {
    if (!raw || typeof raw !== 'object') {
        return undefined
    }
    const obj = raw as Record<string, unknown>
    const text = typeof obj.text === 'string' ? obj.text.trim() : ''
    if (!text) {
        return undefined
    }
    return {
        text,
        ...typeof obj.label === 'string' && obj.label ? {label: obj.label} : {},
        ...typeof obj.range === 'string' && obj.range ? {range: obj.range} : {},
        ...typeof obj.sheet === 'string' && obj.sheet ? {sheet: obj.sheet} : {},
    }
}

function sendRpc(cmd: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (!bridgeReady.value || !pluginWindow || !bridgeToken) {
        return Promise.reject(new Error('OnlyOffice AI 桥接插件尚未就绪，请稍后重试'))
    }
    const id = `oo-${++rpcSeq}`
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pendingRpcs.delete(id)
            reject(new Error(`OnlyOffice 操作超时（${cmd}）`))
        }, RPC_TIMEOUT_MS)
        pendingRpcs.set(id, {resolve, reject, timer})
        pluginWindow!.postMessage({
            source: BRIDGE_SOURCE,
            token: bridgeToken,
            action: 'rpc',
            id,
            cmd,
            params,
        }, pluginOrigin || expectedPluginOrigin())
    })
}

async function getLiveState(): Promise<{
    selection?: EditorSelection
    visible_excerpt?: string
    office_bridge_ready: boolean
    office_meta?: Record<string, unknown>
}> {
    if (!bridgeReady.value) {
        return {
            selection: selection.value,
            visible_excerpt: visibleExcerpt.value,
            office_bridge_ready: false,
        }
    }
    try {
        const res = await sendRpc('get_state')
        const nextSel = normalizeSelection(res.selection)
        if (JSON.stringify(nextSel) !== JSON.stringify(selection.value)) {
            selection.value = nextSel
            notifyEditorSelectionChange()
        }
        const excerpt = typeof res.visible_excerpt === 'string' && res.visible_excerpt.trim()
            ? res.visible_excerpt.trim()
            : undefined
        visibleExcerpt.value = excerpt
        return {
            selection: nextSel,
            visible_excerpt: excerpt,
            office_bridge_ready: true,
            ...res.meta && typeof res.meta === 'object' ? {office_meta: res.meta as Record<string, unknown>} : {},
        }
    } catch {
        return {
            selection: selection.value,
            visible_excerpt: visibleExcerpt.value,
            office_bridge_ready: bridgeReady.value,
        }
    }
}

async function execOfficeAction(cmd: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (source.callbackId === undefined && cmd !== 'get_state') {
        throw new Error('当前文档为只读查看模式，无法直接修改')
    }
    return sendRpc(cmd, params)
}

async function applyDraft(
    content: string,
    mode: DraftApplyMode = 'replace_selection',
    options: {review?: boolean} = {},
): Promise<{applied: boolean, reviewing?: boolean}> {
    if (source.callbackId === undefined) {
        return {applied: false}
    }
    if (mode === 'append') {
        await sendRpc('insert_text', {text: content, append: true})
        return {applied: true}
    }
    await sendRpc('replace_selection', {text: content, review: options.review === true})
    return {applied: true, reviewing: options.review === true}
}

useEventListener(window, 'message', (event: MessageEvent) => {
    const data = event.data
    if (!data) {
        return
    }
    if (data.source === 'onlyoffice') {
        const frame = container.value?.querySelector<HTMLIFrameElement>('iframe[name="frameEditor"]')
        if (!frame?.contentWindow || event.source !== frame.contentWindow) {
            return
        }
        if (data.action === 'selectionPointerClear') {
            clearSelectionAnchor()
            return
        }
        if (data.action === 'selectionPointer' && microApps.assistantVisible && bridgeReady.value && data.rect && typeof data.rect === 'object') {
            const r = data.rect as Record<string, unknown>
            const b = (r.bounds && typeof r.bounds === 'object' ? r.bounds : {}) as Record<string, unknown>
            const x = Number(r.x)
            const topY = Number(r.topY)
            const bottomY = Number(r.bottomY)
            if (Number.isFinite(x) && Number.isFinite(topY) && Number.isFinite(bottomY)) {
                selectionAnchor.value = {
                    x,
                    topY,
                    bottomY,
                    bounds: {
                        left: Number.isFinite(Number(b.left)) ? Number(b.left) : 0,
                        top: Number.isFinite(Number(b.top)) ? Number(b.top) : 0,
                        right: Number.isFinite(Number(b.right)) ? Number(b.right) : (container.value?.clientWidth || 1200),
                        bottom: Number.isFinite(Number(b.bottom)) ? Number(b.bottom) : (container.value?.clientHeight || 800),
                    },
                }
                requestImmediateSelectionPoll()
                if (selectionPollTimer) {
                    clearTimeout(selectionPollTimer)
                }
                selectionPollTimer = setTimeout(() => {
                    selectionPollTimer = null
                    requestImmediateSelectionPoll()
                }, 140)
            }
        }
        return
    }
    if (data.source !== BRIDGE_SOURCE) {
        return
    }
    const expected = expectedPluginOrigin()
    if (event.origin !== expected) {
        return
    }
    if (data.action === 'ready') {
        const win = event.source as Window | null
        if (!win || !belongsToThisEditor(win)) {
            return
        }
        pluginWindow = win
        pluginOrigin = event.origin
        bridgeToken = makeToken()
        bridgeReady.value = true
        if (data.editorType === 'word' || data.editorType === 'cell' || data.editorType === 'slide') {
            bridgeEditorType.value = data.editorType
        }
        win.postMessage({
            source: BRIDGE_SOURCE,
            action: 'init_ack',
            token: bridgeToken,
            aiEnabled: microApps.assistantVisible,
        }, event.origin)
        return
    }
    if (!bridgeToken || data.token !== bridgeToken) {
        return
    }
    if (data.action === 'selection') {
        const nextSel = normalizeSelection(data.selection)
        if (!nextSel) {
            clearSelectionAnchor()
        }
        if (JSON.stringify(nextSel) !== JSON.stringify(selection.value)) {
            selection.value = nextSel
            notifyEditorSelectionChange()
        }
        return
    }
    if (data.action === 'context_menu') {
        clearSelectionAnchor()
        const nextSel = normalizeSelection(data.selection)
        if (nextSel && JSON.stringify(nextSel) !== JSON.stringify(selection.value)) {
            selection.value = nextSel
            notifyEditorSelectionChange()
        }
        if (microApps.assistantVisible) {
            const prompt = typeof data.prompt === 'string' && data.prompt.trim() ? data.prompt.trim() : undefined
            runCommand('ai.open', {
                prompt,
                send: !!prompt && data.autoSend === true,
            })
        }
        return
    }
    if (data.action === 'rpc_result' && typeof data.id === 'string') {
        const pending = pendingRpcs.get(data.id)
        if (!pending) {
            return
        }
        pendingRpcs.delete(data.id)
        clearTimeout(pending.timer)
        if (data.ok) {
            pending.resolve((data.result ?? {}) as Record<string, unknown>)
        } else {
            pending.reject(new Error(typeof data.error === 'string' && data.error ? data.error : 'OnlyOffice 操作失败'))
        }
    }
})

function destroy() {
    resetBridge()
    editor?.destroyEditor()
    editor = null
    container.value?.replaceChildren()
}

function officeAvatarUrl(raw?: string): string | undefined {
    const trimmed = raw?.trim() ?? ''
    if (!trimmed || trimmed.endsWith('/avatar.png')) {
        return undefined
    }
    return /^https?:\/\//i.test(trimmed) ? trimmed : originUrl(trimmed.replace(/^\/+/, ''))
}

async function viewerUser(): Promise<OfficeUser> {
    if (user.userId > 0) {
        const image = officeAvatarUrl(user.info.userimg)
        return {id: String(user.userId), name: user.info.nickname ?? '', ...image ? {image} : {}}
    }
    let viewer = await idbGet('officeViewer')
    if (!viewer) {
        viewer = 1000 + Math.floor(Math.random() * 99000)
        await idbSet('officeViewer', viewer)
    }
    return {id: `viewer_${viewer}`, name: `Viewer_${viewer}`}
}

async function handleRequestUsers(event: {data?: {c?: string, id?: string[]}}) {
    if (event?.data?.c !== 'info' || !Array.isArray(event.data.id) || !editor?.setUsers) {
        return
    }
    const ids = event.data.id
    const users = await Promise.all(ids.map(async rawId => {
        const numericId = Number(rawId)
        if (!Number.isInteger(numericId) || numericId <= 0) {
            return {id: String(rawId), name: String(rawId)}
        }
        const info = numericId === user.userId ? user.info : await userBasic.load(numericId)
        const image = officeAvatarUrl(info?.userimg)
        return {
            id: String(rawId),
            name: info?.nickname ?? String(rawId),
            ...image ? {image} : {},
        }
    }))
    editor?.setUsers({c: 'info', users})
}

async function create() {
    const key = ++requestKey
    destroy()
    failed.value = false
    loading.value++
    try {
        const microAppReady = !microApps.assistantVisible && microApps.ids.length === 0
            ? microApps.refresh()
            : Promise.resolve()
        try {
            await Promise.all([
                loadScript(apiUrl('../office/web-apps/apps/api/documents/api.js')),
                microAppReady,
            ])
        } catch {
            failed.value = true
            return
        }
        const config = officeConfig({...source}, {
            token: user.token,
            user: await viewerUser(),
            language: languageName,
            dark: themeName.value === 'dark',
            electron: isElectron,
            pluginConfigUrl: microApps.assistantVisible ? apiUrl('../ai/assets/office-ai-bridge/config.json') : undefined,
        })
        const {data} = await post<{token: string}>('file/office/token', {config})
        if (key !== requestKey || !container.value || !window.DocsAPI) {
            return
        }
        const placeholder = document.createElement('div')
        placeholder.id = `office-${++placeholderSeq}`
        container.value.append(placeholder)
        editor = new window.DocsAPI.DocEditor(placeholder.id, {
            ...config,
            token: data.token,
            events: {
                onRequestUsers: (event: {data?: {c?: string, id?: string[]}}) => {
                    void handleRequestUsers(event)
                },
            },
        })
        if (source.callbackId === undefined) {
            container.value.querySelector<HTMLIFrameElement>('iframe[name="frameEditor"]')?.addEventListener('load', event => {
                (event.target as HTMLIFrameElement).contentWindow?.postMessage('disableDownload', '*')
            })
        }
    } catch (error) {
        if (error instanceof ApiError && error.message.includes('404 not found')) {
            void dialog.info({title: $L('版本过低'), content: $L('服务器版本过低，请升级服务器。')})
        } else {
            alertApiError(error)
        }
    } finally {
        loading.value--
    }
}

watch(() => microApps.assistantVisible, visible => {
    if (visible && bridgeReady.value && pluginWindow && bridgeToken) {
        pluginWindow.postMessage({
            source: BRIDGE_SOURCE,
            token: bridgeToken,
            action: 'enable_context_menu',
        }, pluginOrigin || expectedPluginOrigin())
    }
})

watch(() => [source.url, source.documentKey, source.callbackId], () => void create(), {immediate: true, flush: 'post'})

onBeforeUnmount(() => {
    requestKey++
    destroy()
})

defineExpose({
    isBridgeReady: () => bridgeReady.value,
    getSelection: () => selection.value,
    getVisibleText: () => visibleExcerpt.value,
    getLiveState,
    execOfficeAction,
    applyDraft,
})
</script>

<template>
    <div class="relative size-full">
        <div ref="container" class="absolute inset-0 *:size-full" />
        <SelectionAiBar
            :visible="floatBarVisible"
            :anchor="selectionAnchor"
            :actions="floatActions"
            :z-index="20"
            @select="triggerFloatAction"
        />
        <div v-if="loading > 0" class="absolute inset-0 z-10 flex items-center justify-center"><DooSpin /></div>
        <DooAlert v-else-if="failed" class="absolute top-1/2 left-1/2 z-10 -translate-1/2" type="danger" show-icon>{{ $L('组件加载失败！') }}</DooAlert>
    </div>
</template>
