/**
 * 把业务状态接到接口层和 WebSocket：身份请求头、端到端加密、负责人视角参数、登录失效、补填资料、
 * 项目 / 任务 / 会话已不存在、网络异常、加载圈
 */
import {configureApi, get, type ApiData, type ApiRequest, type ProfileField} from '@/api/client'
import {decryptPayload, encryptPayload, getLocalKey, shouldEncrypt, type ServerKey} from '@/api/e2e'
import {useDialogStore} from '@/dialog/store'
import {meetingSharekey} from '@/meeting/sharekey'
import {$L} from '@/i18n'
import {OWNER_VIEW_PATHS, useOwnerViewStore} from '@/project/owner-view'
import {useProjectStore} from '@/project/store'
import {configureSocket, sendSocket, socketFd} from '@/realtime/socket'
import {useSystemStore} from '@/system/settings'
import {useTaskStore} from '@/task/store'
import {dialog} from '@/ui/dialog'
import {editUserData, fetchUserInfo} from '@/user/api'
import {useUserStore} from '@/user/store'
import {getClientId} from './cache'
import {appStatus, hideSpinner, showSpinner} from './status'

let serverKey: Promise<ServerKey | null> | null = null

/**
 * 服务端公钥（按客户端 ID 分配），取不到时这次不加密数据，下次再取
 */
function getServerKey(): Promise<ServerKey | null> {
    serverKey ??= getClientId()
        .then(clientId => get<ServerKey>('users/key/client', {client_id: clientId}, {encrypt: false}))
        .then(({data}) => data)
        .catch(error => {
            console.warn('[e2e]', error)
            serverKey = null
            return null
        })
    return serverKey
}

// debug 环境一律不加密，方便抓包调试
const debug = window.systemInfo.debug === 'yes'

function e2eEnabled(): boolean {
    return !debug && useSystemStore().settings.e2e_message === 'open'
}

async function encryptRequest(request: ApiRequest) {
    const clientId = await getClientId()
    const parts: string[] = []
    const key = await getServerKey()
    if (key?.type === 'pgp') {
        parts.push(`encrypt_type=${key.type};encrypt_id=${key.id}`)
        request.method = 'post'
        request.data = {encrypted: await encryptPayload(request.data, key)}
    }
    parts.push(`client_type=pgp;client_key=${(await getLocalKey(clientId)).publicKeyB64}`)
    request.headers['encrypt'] = parts.join(';')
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

    configureApi({
        authHeaders: () => {
            const sharekey = user.token ? '' : meetingSharekey()
            return {token: user.token, fd: socketFd(), ...sharekey ? {sharekey} : {}}
        },
        async prepare(request) {
            await addOwnerView(request)
            const encrypt = request.options.encrypt ?? (e2eEnabled() && shouldEncrypt(request.path))
            if (encrypt && !debug) {
                await encryptRequest(request)
            }
        },
        async decode(result, request) {
            const encrypted = (result as {encrypted?: unknown}).encrypted
            if (request.headers['encrypt'] && typeof encrypted === 'string') {
                return await decryptPayload(encrypted, await getClientId()) as typeof result
            }
            return result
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
            if (e2eEnabled()) {
                const {publicKeyB64} = await getLocalKey(await getClientId())
                sendSocket('encrypt', {type: 'pgp', key: publicKeyB64})
            }
        },
        async decode(message) {
            if (message.type === 'encrypt' && typeof message['encrypted'] === 'string') {
                return await decryptPayload(message['encrypted'], await getClientId()) as typeof message
            }
            return message
        },
    })
}
