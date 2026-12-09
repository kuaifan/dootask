/**
 * 把业务状态接到接口层和 WebSocket：身份请求头、端到端加密、负责人视角参数、登录失效、补填资料、
 * 项目 / 任务 / 会话已不存在、网络异常、加载圈
 */
import {watch} from 'vue'
import {configureApi, post, type ApiData, type ApiRequest, type ProfileField} from '@/api/client'
import {
    createHandshake,
    decryptHttpPayload,
    decryptWsPayload,
    E2E_HEADER,
    encryptHttpPayload,
    normalizeApiPath,
    shouldEncrypt,
    type E2eSession,
    type HandshakeResponse,
} from '@/api/e2e'
import {useDialogStore} from '@/dialog/store'
import {meetingSharekey} from '@/meeting/sharekey'
import {$L} from '@/i18n'
import {OWNER_VIEW_PATHS, useOwnerViewStore} from '@/project/owner-view'
import {useProjectStore} from '@/project/store'
import {configureSocket, sendSocket, socketFd, socketState} from '@/realtime/socket'
import {useSystemStore} from '@/system/settings'
import {useTaskStore} from '@/task/store'
import {dialog} from '@/ui/dialog'
import {editUserData, fetchUserInfo} from '@/user/api'
import {useUserStore} from '@/user/store'
import {appStatus, hideSpinner, showSpinner} from './status'

interface SessionSlot {
    apiUrl: string
    sid?: string
    promise: Promise<E2eSession>
}

let sessionSlot: SessionSlot | null = null
let wsSession: E2eSession | null = null
let wsSyncedState: {openCount: number, sid: string} | null = null
const requestSessions = new WeakMap<ApiRequest, E2eSession>()

/**
 * 与服务端协商 E2E 会话密钥（并发请求复用同一次握手；切换服务器地址后自动重新协商）
 */
function ensureSession(): Promise<E2eSession> {
    const currentApiUrl = window.systemInfo.apiUrl ?? ''
    if (sessionSlot && sessionSlot.apiUrl === currentApiUrl) {
        return sessionSlot.promise
    }
    const handshake = createHandshake()
    const slot: SessionSlot = {
        apiUrl: currentApiUrl,
        promise: post<HandshakeResponse>('e2e/handshake', {pub: handshake.publicKeyB64}, {encrypt: false})
            .then(({data}) => {
                const session = handshake.complete(data.pub, data.sid)
                slot.sid = session.sid
                return session
            })
            .catch(error => {
                if (sessionSlot === slot) {
                    sessionSlot = null
                }
                throw error
            }),
    }
    sessionSlot = slot
    return slot.promise
}

/**
 * 清理本地缓存会话：传 expiredSid 时仅在仍指向该失效会话时清理，避免并发误清刚协商的新会话
 */
function invalidateSession(expiredSid?: string): void {
    if (wsSession && (!expiredSid || wsSession.sid === expiredSid)) {
        wsSession = null
        wsSyncedState = null
    }
    if (!sessionSlot) {
        return
    }
    if (!expiredSid || sessionSlot.sid === expiredSid) {
        sessionSlot = null
    }
}

// debug 环境一律不加密，方便抓包调试
const debug = window.systemInfo.debug === 'yes'

function e2eEnabled(): boolean {
    return !debug && useSystemStore().settings.e2e_message === 'open'
}

async function encryptRequest(request: ApiRequest) {
    const session = await ensureSession()
    requestSessions.set(request, session)
    request.headers[E2E_HEADER] = session.sid
    request.method = 'post'
    request.data = {encrypted: encryptHttpPayload(session, request.path, request.data)}
}

async function syncSocketEncrypt(): Promise<void> {
    if (!socketState.connected) {
        return
    }
    const openCount = socketState.openCount
    if (e2eEnabled()) {
        const session = await ensureSession()
        if (socketState.connected && socketState.openCount === openCount) {
            if (wsSyncedState?.openCount === openCount && wsSyncedState.sid === session.sid) {
                return
            }
            wsSession = session
            wsSyncedState = {openCount, sid: session.sid}
            sendSocket('encrypt', {sid: session.sid})
        }
    } else {
        if (wsSyncedState?.openCount === openCount && wsSyncedState.sid === '') {
            return
        }
        wsSession = null
        wsSyncedState = {openCount, sid: ''}
        sendSocket('encrypt', {sid: ''})
    }
}

async function completeProfile(field: ProfileField): Promise<void> {
    const texts = field === 'nickname'
        ? {title: $L('设置昵称'), placeholder: $L('请输入您的昵称'), empty: $L('请输入昵称')}
        : {title: $L('设置联系电话'), placeholder: $L('请输入您的联系电话'), empty: $L('请输入联系电话')}
    const value = await dialog.input({
        title: texts.title,
        placeholder: texts.placeholder,
        okText: $L('保存'),
        autofocus: true,
        onOk: async value => {
            if (!value) {
                throw texts.empty
            }
            await editUserData({[field]: value})
            await useUserStore().save(await fetchUserInfo())
        },
    })
    if (value === null) {
        throw new Error('')
    }
}

/** 负责人视角开启时，只读接口带上所选部门（调用方自己传了、或 departmentOwner:false 时不加） */
async function addOwnerView(request: ApiRequest) {
    if (!OWNER_VIEW_PATHS.has(request.path) || request.options.departmentOwner === false || request.data['department_owner_ids'] !== undefined) {
        return
    }
    // 要等系统设置才知道负责人视角是否可用
    await useSystemStore().load().catch(() => {})
    const ids = useOwnerViewStore().query()
    if (ids) {
        request.data['department_owner_ids'] = ids
    }
}

/** -4001 ~ -4004：项目 / 任务 / 会话已不存在时从本地删掉，-4004 子任务有变化时重拉 */
function resourceGone(ret: number, data: ApiData) {
    const warn = (error: unknown) => console.warn('[api]', error)
    switch (ret) {
        case -4001:
            useProjectStore().forget([Number(data['project_id'])])
            break
        case -4002: {
            const tasks = useTaskStore()
            // force：正在查看的任务也删（详情页随之关闭）
            if (data['force'] === 1) {
                tasks.viewing = 0
            }
            tasks.forget([Number(data['task_id'])])
            break
        }
        case -4003:
            useDialogStore().forget([Number(data['dialog_id'])])
            break
        case -4004:
            useTaskStore().loadForParent(Number(data['task_id'])).catch(warn)
            break
    }
}

export function setupApi(): void {
    const user = useUserStore()
    const system = useSystemStore()

    configureApi({
        authHeaders: () => {
            const sharekey = user.token ? '' : meetingSharekey()
            return {token: user.token, fd: socketFd(), ...sharekey ? {sharekey} : {}}
        },
        async prepare(request) {
            await addOwnerView(request)
            if (!debug && request.options.encrypt === undefined && shouldEncrypt(request.path) && !system.loaded && normalizeApiPath(request.path) !== 'system/setting') {
                await system.load().catch(() => {})
            }
            const encrypt = request.options.encrypt ?? (e2eEnabled() && shouldEncrypt(request.path))
            if (encrypt && !debug) {
                await encryptRequest(request)
            }
        },
        async decode(result, request) {
            const encrypted = (result as {encrypted?: unknown}).encrypted
            const session = requestSessions.get(request)
            if (session && typeof encrypted === 'string') {
                return decryptHttpPayload(session, request.path, encrypted) as typeof result
            }
            return result
        },
        e2eExpired(request) {
            invalidateSession(request.headers[E2E_HEADER])
            if (socketState.connected && e2eEnabled()) {
                void syncSocketEncrypt().catch(error => console.warn('[e2e]', error))
            }
        },
        authExpired(msg, notify) {
            user.expire()
            if (notify) {
                appStatus.authExpired = msg
            }
        },
        completeProfile,
        resourceGone,
        networkError() {
            appStatus.networkError = $L('网络连接失败，请检查网络设置。')
        },
        showSpinner,
        hideSpinner,
    })

    configureSocket({
        async opened() {
            await system.load().catch(() => {})
            await syncSocketEncrypt()
        },
        async decode(message) {
            if (message.type === 'e2e_reset') {
                invalidateSession()
                if (socketState.connected && e2eEnabled()) {
                    void syncSocketEncrypt().catch(error => console.warn('[e2e]', error))
                }
                return message
            }
            if (message.type === 'encrypt' && typeof message['encrypted'] === 'string') {
                const session = wsSession ?? await ensureSession()
                return decryptWsPayload(session, message['encrypted']) as typeof message
            }
            return message
        },
    })

    // 管理员热切换 e2e_message 开关时，已建立的 WebSocket 连接实时同步加密状态
    watch(() => system.settings.e2e_message, () => {
        if (socketState.connected) {
            void syncSocketEncrypt().catch(error => console.warn('[e2e]', error))
        }
    })
}
