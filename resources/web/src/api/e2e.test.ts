import {describe, expect, it} from 'vitest'
import {x25519} from '@noble/curves/ed25519.js'
import {
    base64UrlDecode,
    base64UrlEncode,
    createHandshake,
    decryptHttpPayload,
    decryptRaw,
    decryptWsPayload,
    deriveSessionKeys,
    encryptHttpPayload,
    encryptRaw,
    httpAad,
    normalizeApiPath,
    shouldEncrypt,
    wsAad,
} from './e2e'

function hexToBytes(hex: string): Uint8Array {
    const out = new Uint8Array(hex.length / 2)
    for (let i = 0; i < out.length; i++) {
        out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    }
    return out
}

function bytesToHex(bytes: Uint8Array): string {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

describe('端到端加密（X25519 + XChaCha20-Poly1305）', () => {
    it('默认全量 JSON 接口加密，排除握手、下载、上传与外部完整地址', () => {
        expect(shouldEncrypt('users/login')).toBe(true)
        expect(shouldEncrypt('users/info')).toBe(true)
        expect(shouldEncrypt('project/lists')).toBe(true)
        expect(shouldEncrypt('dialog/msg/sendtext')).toBe(true)
        expect(shouldEncrypt('system/setting')).toBe(true)

        expect(shouldEncrypt('e2e/handshake')).toBe(false)
        expect(shouldEncrypt('/api/e2e/handshake')).toBe(false)
        expect(shouldEncrypt('dialog/msg/download?msg_id=1')).toBe(false)
        expect(shouldEncrypt('dialog/msg/sendfile')).toBe(false)
        expect(shouldEncrypt('upload/chunk')).toBe(false)
        expect(shouldEncrypt('https://example.com/api/system/setting')).toBe(false)
    })

    it('路径归一化与服务端保持一致', () => {
        expect(normalizeApiPath('/api/Dialog/Msg/SendText/?a=1')).toBe('dialog/msg/sendtext')
        expect(normalizeApiPath('users/login')).toBe('users/login')
    })

    it('完整握手、HTTP 双向加解密与 WS 推送解密', () => {
        const client = createHandshake()
        const serverKp = x25519.keygen()
        const sid = '0123456789abcdef0123456789abcdef'

        const clientSession = client.complete(base64UrlEncode(serverKp.publicKey), sid)
        const serverShared = x25519.getSharedSecret(serverKp.secretKey, base64UrlDecode(client.publicKeyB64))
        const serverKeys = deriveSessionKeys(serverShared, sid)

        // 客户端加密 → 服务端用 c2s 解密
        const reqCipher = encryptHttpPayload(clientSession, 'dialog/msg/sendtext', {text: '你好，世界！', list: [1, 2, 3]})
        expect(reqCipher).toMatch(/^[A-Za-z0-9_-]+$/)
        const serverDecrypted = JSON.parse(decryptRaw(reqCipher, httpAad(sid, 'api/dialog/msg/sendtext'), serverKeys.c2s))
        expect(serverDecrypted).toEqual({text: '你好，世界！', list: [1, 2, 3]})

        // 服务端用 s2c 加密响应 → 客户端解密
        const resCipher = encryptRaw(JSON.stringify({ret: 1, msg: 'ok', data: {id: 99}}), httpAad(sid, 'dialog/msg/sendtext'), serverKeys.s2c)
        expect(decryptHttpPayload(clientSession, 'dialog/msg/sendtext', resCipher)).toEqual({ret: 1, msg: 'ok', data: {id: 99}})

        // 服务端用 s2c 加密 WS 消息 → 客户端解密
        const wsCipher = encryptRaw(JSON.stringify({type: 'dialog', data: {id: 7}}), wsAad(sid), serverKeys.s2c)
        expect(decryptWsPayload(clientSession, wsCipher)).toEqual({type: 'dialog', data: {id: 7}})
    })

    it('跨接口 AAD 不匹配或密文被篡改时解密失败', () => {
        const client = createHandshake()
        const serverKp = x25519.keygen()
        const sid = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
        const session = client.complete(base64UrlEncode(serverKp.publicKey), sid)

        const cipher = encryptRaw(JSON.stringify({ret: 1}), httpAad(sid, 'users/info'), session.s2c)
        expect(() => decryptHttpPayload(session, 'users/login', cipher)).toThrow()

        const tampered = base64UrlDecode(cipher)
        tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff
        expect(() => decryptHttpPayload(session, 'users/info', base64UrlEncode(tampered))).toThrow()
    })

    it('支持大体积 JSON（超过 100KB 不发生栈溢出）', () => {
        const client = createHandshake()
        const serverKp = x25519.keygen()
        const sid = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        const session = client.complete(base64UrlEncode(serverKp.publicKey), sid)

        const payload = {big: '中'.repeat(50_000)}
        const encrypted = encryptRaw(JSON.stringify(payload), httpAad(sid, 'dialog/msg/list'), session.s2c)
        expect(decryptHttpPayload(session, 'dialog/msg/list', encrypted)).toEqual(payload)
    })

    it('无 crypto.subtle（非 HTTPS / HTTP 内网环境）下依然正常工作', () => {
        const originalCrypto = globalThis.crypto
        Object.defineProperty(globalThis, 'crypto', {
            value: {getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto)},
            configurable: true,
        })
        try {
            expect((globalThis.crypto as {subtle?: unknown}).subtle).toBeUndefined()
            const client = createHandshake()
            const serverKp = x25519.keygen()
            const sid = 'cccccccccccccccccccccccccccccccc'
            const session = client.complete(base64UrlEncode(serverKp.publicKey), sid)
            const encrypted = encryptRaw(JSON.stringify({ok: true}), wsAad(sid), session.s2c)
            expect(decryptWsPayload(session, encrypted)).toEqual({ok: true})
        } finally {
            Object.defineProperty(globalThis, 'crypto', {value: originalCrypto, configurable: true})
        }
    })

    it('与 PHP ext-sodium 固定跨语言测试向量完全一致', () => {
        const clientPriv = hexToBytes('0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20')
        const serverPriv = hexToBytes('6465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f80818283')
        const sid = '0123456789abcdef0123456789abcdef'
        const nonce = hexToBytes('c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedf')

        expect(base64UrlEncode(x25519.getPublicKey(clientPriv))).toBe('B6N8vBQgk8i3VdwbEOhstCY3StFqqFPtC9_AsrhtHHw')
        expect(base64UrlEncode(x25519.getPublicKey(serverPriv))).toBe('fZwkMWU5glwYluV_KBl3Rnk85gy-461H2p0HuF-lXio')

        const shared = x25519.getSharedSecret(clientPriv, x25519.getPublicKey(serverPriv))
        expect(bytesToHex(shared)).toBe('148ec3d260615114e3d25c79551b7809f4716199beb8b04dd775cf146ca7ef3e')

        const keys = deriveSessionKeys(shared, sid)
        expect(bytesToHex(keys.c2s)).toBe('31e7ab8f003f04dd6d2ab5def01aaf31657199fca5fe6fafe3783403e0ab6142')
        expect(bytesToHex(keys.s2c)).toBe('bafd5cdf3c5b33c3d718b413317fa9d1e33607a0b5a06a9b4826911697022d1a')

        const httpWire = encryptRaw('{"hello":"世界","n":42}', httpAad(sid, 'dialog/msg/sendtext'), keys.c2s, nonce)
        expect(httpWire).toBe('yMnKy8zNzs_Q0dLT1NXW19jZ2tvc3d7fiuzgHz0bAWHNwkLP0G-fz35ez_fwu5_5qDaVixw508rFG9gcl5dWCiE')
        expect(decryptRaw(httpWire, httpAad(sid, 'dialog/msg/sendtext'), keys.c2s)).toBe('{"hello":"世界","n":42}')

        const wsWire = encryptRaw('{"type":"dialog","msg":"你好"}', wsAad(sid), keys.s2c, nonce)
        expect(wsWire).toBe('yMnKy8zNzs_Q0dLT1NXW19jZ2tvc3d7fWqxAskGTawUwEhfsg74zKVhAdyGfjenk6AOmo61hqCy5w9ml3SdCPQIfRNmCkxWg')
        expect(decryptRaw(wsWire, wsAad(sid), keys.s2c)).toBe('{"type":"dialog","msg":"你好"}')
    })
})
