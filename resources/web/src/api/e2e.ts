/**
 * 传输层加密（系统开启 e2e_message 时）：X25519 密钥交换 + HKDF-SHA256 + XChaCha20-Poly1305
 * - 首次请求前与服务端握手（POST api/e2e/handshake），协商双向对称会话密钥（c2s / s2c）
 * - 后续 HTTP 请求仅在请求头携带 32 字符 X-E2E-Sid，请求/响应体用 AEAD 对称加密
 * - WebSocket 推送复用同一个 sid，纯 JS 恒定时间实现，兼容 HTTP / HTTPS / WebView / Electron / App
 */
import {xchacha20poly1305} from '@noble/ciphers/chacha.js'
import {x25519} from '@noble/curves/ed25519.js'
import {hkdf} from '@noble/hashes/hkdf.js'
import {sha256} from '@noble/hashes/sha2.js'
import {randomBytes} from '@noble/hashes/utils.js'

export const E2E_HEADER = 'X-E2E-Sid'

/** 服务端在会话过期或解密失败时明文返回此 ret，客户端自动重建会话并重试一次 */
export const E2E_EXPIRED_RET = -4099

export const E2E_INFO_C2S = 'dootask-e2e-v2-c2s'
export const E2E_INFO_S2C = 'dootask-e2e-v2-s2c'

const NONCE_BYTES = 24
const TAG_BYTES = 16
const KEY_BYTES = 32

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export interface HandshakeResponse {
    sid: string
    pub: string
    ttl: number
}

export interface E2eSession {
    readonly sid: string
    readonly c2s: Uint8Array
    readonly s2c: Uint8Array
}

export interface PendingHandshake {
    readonly publicKeyB64: string
    complete(serverPubB64: string, sid: string): E2eSession
}

// 握手接口与二进制/流式下载上传接口不走 JSON 密文信封
const EXCLUDE_PATHS = new Set([
    'e2e/handshake',
    'dialog/msg/download',
    'dialog/msg/sendfile',
    'upload/chunk',
    'file/content/download',
    'file/download',
    'project/task/filedown',
])

export function normalizeApiPath(path: string): string {
    const clean = path.split('?', 1)[0]!.replace(/^\/+|\/+$/g, '')
    const withoutPrefix = /^api\//i.test(clean) ? clean.slice(4) : clean
    return withoutPrefix.replace(/^\/+|\/+$/g, '').toLowerCase()
}

export function shouldEncrypt(path: string): boolean {
    if (/^https?:\/\//i.test(path)) {
        return false
    }
    const normalized = normalizeApiPath(path)
    return normalized !== '' && !EXCLUDE_PATHS.has(normalized)
}

export function base64UrlEncode(bytes: Uint8Array): string {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecode(encoded: string): Uint8Array {
    if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) {
        throw new Error('Invalid base64url string')
    }
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encoded.length % 4) % 4)
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
    }
    return bytes
}

function isAllZero(bytes: Uint8Array): boolean {
    let acc = 0
    for (let i = 0; i < bytes.length; i++) {
        acc |= bytes[i]!
    }
    return acc === 0
}

export function deriveSessionKeys(sharedSecret: Uint8Array, sid: string): {c2s: Uint8Array, s2c: Uint8Array} {
    const salt = encoder.encode(sid)
    return {
        c2s: hkdf(sha256, sharedSecret, salt, encoder.encode(E2E_INFO_C2S), KEY_BYTES),
        s2c: hkdf(sha256, sharedSecret, salt, encoder.encode(E2E_INFO_S2C), KEY_BYTES),
    }
}

/**
 * 发起客户端握手：生成临时 X25519 密钥对，收到服务端响应后派生双向对称密钥并抹除临时私钥
 */
export function createHandshake(): PendingHandshake {
    const {secretKey, publicKey} = x25519.keygen()
    let finished = false
    return {
        publicKeyB64: base64UrlEncode(publicKey),
        complete(serverPubB64: string, sid: string): E2eSession {
            if (finished) {
                throw new Error('Handshake already completed')
            }
            finished = true
            try {
                if (!/^[a-f0-9]{32}$/.test(sid)) {
                    throw new Error('Invalid E2E session id')
                }
                const serverPub = base64UrlDecode(serverPubB64)
                if (serverPub.length !== KEY_BYTES) {
                    throw new Error('Invalid server public key')
                }
                const sharedSecret = x25519.getSharedSecret(secretKey, serverPub)
                if (isAllZero(sharedSecret)) {
                    throw new Error('Weak shared secret')
                }
                try {
                    const {c2s, s2c} = deriveSessionKeys(sharedSecret, sid)
                    return {sid, c2s, s2c}
                } finally {
                    sharedSecret.fill(0)
                }
            } finally {
                secretKey.fill(0)
            }
        },
    }
}

export function httpAad(sid: string, path: string): Uint8Array {
    return encoder.encode(`http:${sid}:${normalizeApiPath(path)}`)
}

export function wsAad(sid: string): Uint8Array {
    return encoder.encode(`ws:${sid}`)
}

export function encryptRaw(plaintext: string, aad: Uint8Array, key: Uint8Array, nonce?: Uint8Array): string {
    const iv = nonce ?? randomBytes(NONCE_BYTES)
    const cipher = xchacha20poly1305(key, iv, aad).encrypt(encoder.encode(plaintext))
    const combined = new Uint8Array(iv.length + cipher.length)
    combined.set(iv, 0)
    combined.set(cipher, iv.length)
    return base64UrlEncode(combined)
}

export function decryptRaw(encoded: string, aad: Uint8Array, key: Uint8Array): string {
    const raw = base64UrlDecode(encoded)
    if (raw.length < NONCE_BYTES + TAG_BYTES) {
        throw new Error('Ciphertext too short')
    }
    const nonce = raw.subarray(0, NONCE_BYTES)
    const cipher = raw.subarray(NONCE_BYTES)
    const plain = xchacha20poly1305(key, nonce, aad).decrypt(cipher)
    return decoder.decode(plain)
}

/**
 * 加密 HTTP 请求数据
 */
export function encryptHttpPayload(session: E2eSession, path: string, data: unknown): string {
    return encryptRaw(JSON.stringify(data), httpAad(session.sid, path), session.c2s)
}

/**
 * 解密 HTTP 响应密文
 */
export function decryptHttpPayload(session: E2eSession, path: string, encrypted: string): unknown {
    return JSON.parse(decryptRaw(encrypted, httpAad(session.sid, path), session.s2c))
}

/**
 * 解密 WebSocket 推送密文
 */
export function decryptWsPayload(session: E2eSession, encrypted: string): unknown {
    return JSON.parse(decryptRaw(encrypted, wsAad(session.sid), session.s2c))
}
