/**
 * 端到端加密（系统开启 e2e_message 时）：OpenPGP，密钥对每次打开页面生成一次，口令是客户端 ID
 * - 请求：数据用服务端公钥加密，请求头 encrypt 带上服务端密钥 ID 和本地公钥
 * - 返回 / WebSocket 推送：服务端用本地公钥加密，这里用私钥解密
 * - openpgp 只在第一次用到时加载
 */
import type {PrivateKey} from 'openpgp/lightweight'

export interface ServerKey {
    type: string
    id: string | number
    key: string
}

interface LocalKey {
    publicKey: string
    privateKey: PrivateKey
    /** 去掉首尾标记的公钥，URL 安全编码（请求头、WebSocket 用） */
    publicKeyB64: string
}

// 这些接口在开启端到端加密时自动加密，* 结尾为前缀匹配
const ENCRYPT_PATHS = [
    'users/login',
    'users/editpass',
    'users/operation',
    'users/delete/account',
    'system/license',
    'users/bot/*',
    'dialog/msg/*',
]

export function shouldEncrypt(path: string): boolean {
    return ENCRYPT_PATHS.some(item => item.endsWith('*') ? path.startsWith(item.slice(0, -1)) : path === item)
}

const loadPgp = () => import('openpgp/lightweight')

// 与服务端约定的 URL 安全编码：+ → -，/ → _，换行 → $
function urlSafe(value: string): string {
    return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/\n/g, '$')
}

function stripArmor(armored: string, type: 'PUBLIC KEY BLOCK' | 'MESSAGE'): string {
    return armored.replace(new RegExp(`\\s*-----(BEGIN|END) PGP ${type}-----\\s*`, 'g'), '')
}

let localKey: Promise<LocalKey> | null = null

/**
 * 本地密钥对（第一次调用时生成）
 */
export function getLocalKey(passphrase: string): Promise<LocalKey> {
    localKey ??= (async () => {
        const pgp = await loadPgp()
        const {publicKey, privateKey} = await pgp.generateKey({
            type: 'ecc',
            curve: 'curve25519Legacy',
            passphrase,
            userIDs: [{name: 'doo', email: 'admin@admin.com'}],
        })
        return {
            publicKey,
            privateKey: await pgp.decryptKey({privateKey: await pgp.readPrivateKey({armoredKey: privateKey}), passphrase}),
            publicKeyB64: urlSafe(stripArmor(publicKey, 'PUBLIC KEY BLOCK')),
        }
    })().catch(error => {
        localKey = null
        throw error
    })
    return localKey
}

/**
 * 用服务端公钥加密请求数据，返回去掉首尾标记的密文
 */
export async function encryptPayload(data: unknown, serverKey: ServerKey): Promise<string> {
    const pgp = await loadPgp()
    const encrypted = await pgp.encrypt({
        message: await pgp.createMessage({text: JSON.stringify(data)}),
        encryptionKeys: await pgp.readKey({armoredKey: serverKey.key}),
    })
    return stripArmor(encrypted, 'MESSAGE')
}

/**
 * 解密服务端发来的密文（去掉了首尾标记），返回解析后的 JSON
 */
export async function decryptPayload(encrypted: string, passphrase: string): Promise<unknown> {
    const pgp = await loadPgp()
    const {privateKey} = await getLocalKey(passphrase)
    const {data} = await pgp.decrypt({
        message: await pgp.readMessage({armoredMessage: `-----BEGIN PGP MESSAGE-----\n\n${encrypted}\n-----END PGP MESSAGE-----`}),
        decryptionKeys: privateKey,
    })
    return JSON.parse(String(data))
}
