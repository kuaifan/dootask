// @vitest-environment node
// jsdom 的 TextEncoder 返回的 Uint8Array 不是 openpgp 认的那个，加解密在 node 环境里测
import {describe, expect, it} from 'vitest'
import {decryptPayload, encryptPayload, getLocalKey, shouldEncrypt} from './e2e'

describe('端到端加密', () => {
    it('按接口判断是否加密', () => {
        expect(shouldEncrypt('users/login')).toBe(true)
        expect(shouldEncrypt('users/login/qrcode')).toBe(false)
        expect(shouldEncrypt('dialog/msg/sendtext')).toBe(true)
        expect(shouldEncrypt('users/bot/list')).toBe(true)
        expect(shouldEncrypt('users/info')).toBe(false)
    })

    it('用本地公钥加密的内容能解开', async () => {
        const local = await getLocalKey('abc123')
        expect(local.publicKeyB64).not.toMatch(/-----|\n|\+|\//)
        const encrypted = await encryptPayload({hello: '世界'}, {type: 'pgp', id: 1, key: local.publicKey})
        expect(encrypted).not.toContain('-----')
        await expect(decryptPayload(encrypted, 'abc123')).resolves.toEqual({hello: '世界'})
    }, 20_000)
})
