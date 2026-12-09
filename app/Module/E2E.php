<?php

namespace App\Module;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Cache;
use SodiumException;

/**
 * 传输层加密（X25519 密钥交换 + HKDF-SHA256 + XChaCha20-Poly1305）
 *
 * - 客户端通过 POST api/e2e/handshake 发送临时 X25519 公钥，协商双向对称会话密钥（c2s / s2c）
 * - 后续 HTTP 请求仅在请求头携带 32 字符 X-E2E-Sid，请求/响应体以 AEAD 对称加密传输
 * - WebSocket 连接复用同一个 sid，PushTask 推送时以 s2c 密钥对称加密
 */
class E2E
{
    public const HEADER_SID = 'X-E2E-Sid';

    /** 会话过期或解密失败时明文返回此 ret，客户端自动重握手并重试一次 */
    public const RET_SESSION_EXPIRED = -4099;

    /** 会话密钥缓存有效期（秒）：7 天，使用期间滑动续期 */
    public const SESSION_TTL = 604800;

    /** 会话续期节流窗口（秒）：1 小时内不重复写缓存 */
    private const SESSION_REFRESH_WINDOW = 3600;

    /** WebSocket fd -> sid 绑定有效期（秒）：1 天，心跳自动续期 */
    private const WS_TTL = 86400;

    private const SESSION_CACHE_PREFIX = 'E2E::session:';
    private const WS_CACHE_PREFIX = 'User::encrypt:';

    public const INFO_C2S = 'dootask-e2e-v2-c2s';
    public const INFO_S2C = 'dootask-e2e-v2-s2c';

    /**
     * 握手：用客户端临时 X25519 公钥协商双向会话密钥并缓存
     *
     * @return array{sid: string, pub: string, ttl: int}
     */
    public static function handshake(string $clientPubB64): array
    {
        $clientPub = self::base64UrlDecode(trim($clientPubB64));
        if ($clientPub === null || strlen($clientPub) !== SODIUM_CRYPTO_BOX_PUBLICKEYBYTES) {
            throw new ApiException('无效的客户端公钥');
        }

        $serverKeypair = sodium_crypto_box_keypair();
        $serverSecret = sodium_crypto_box_secretkey($serverKeypair);
        $serverPub = sodium_crypto_box_publickey($serverKeypair);

        try {
            $sharedSecret = sodium_crypto_scalarmult($serverSecret, $clientPub);
        } catch (SodiumException) {
            throw new ApiException('密钥协商失败');
        } finally {
            sodium_memzero($serverSecret);
            sodium_memzero($serverKeypair);
        }

        $sid = bin2hex(random_bytes(16));
        $keys = self::deriveKeys($sharedSecret, $sid);
        sodium_memzero($sharedSecret);

        Cache::put(self::SESSION_CACHE_PREFIX . $sid, [
            'c2s' => base64_encode($keys['c2s']),
            's2c' => base64_encode($keys['s2c']),
            'refreshed_at' => time(),
        ], self::SESSION_TTL);

        return [
            'sid' => $sid,
            'pub' => self::base64UrlEncode($serverPub),
            'ttl' => self::SESSION_TTL,
        ];
    }

    /**
     * 通过 HKDF-SHA256 从共享密钥派生双向对称密钥
     *
     * @return array{c2s: string, s2c: string}
     */
    public static function deriveKeys(string $sharedSecret, string $sid): array
    {
        return [
            'c2s' => hash_hkdf('sha256', $sharedSecret, SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES, self::INFO_C2S, $sid),
            's2c' => hash_hkdf('sha256', $sharedSecret, SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES, self::INFO_S2C, $sid),
        ];
    }

    /**
     * 读取会话密钥（命中后按窗口滑动续期）
     *
     * @return array{c2s: string, s2c: string}|null
     */
    public static function getSession(string $sid): ?array
    {
        if (!self::isValidSid($sid)) {
            return null;
        }

        $raw = Cache::get(self::SESSION_CACHE_PREFIX . $sid);
        if (!is_array($raw) || !is_string($raw['c2s'] ?? null) || !is_string($raw['s2c'] ?? null)) {
            return null;
        }

        $c2s = base64_decode($raw['c2s'], true);
        $s2c = base64_decode($raw['s2c'], true);
        $keyLen = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES;
        if (!is_string($c2s) || !is_string($s2c) || strlen($c2s) !== $keyLen || strlen($s2c) !== $keyLen) {
            return null;
        }

        $now = time();
        if ($now - (int)($raw['refreshed_at'] ?? 0) >= self::SESSION_REFRESH_WINDOW) {
            $raw['refreshed_at'] = $now;
            Cache::put(self::SESSION_CACHE_PREFIX . $sid, $raw, self::SESSION_TTL);
        }

        return [
            'c2s' => $c2s,
            's2c' => $s2c,
        ];
    }

    /**
     * 解密 HTTP 请求密文，返回 JSON 解码后的数组；失败返回 null
     *
     * @param array{c2s: string, s2c: string} $session
     * @return array<mixed>|null
     */
    public static function decryptHttp(array $session, string $sid, string $apiPath, string $encoded): ?array
    {
        $plain = self::decrypt($encoded, self::httpAad($sid, $apiPath), $session['c2s']);
        if ($plain === null) {
            return null;
        }
        $decoded = json_decode($plain, true);
        return is_array($decoded) ? $decoded : null;
    }

    /**
     * 加密 HTTP 响应明文（JSON 字符串）
     *
     * @param array{c2s: string, s2c: string} $session
     */
    public static function encryptHttp(array $session, string $sid, string $apiPath, string $plaintext): string
    {
        return self::encrypt($plaintext, self::httpAad($sid, $apiPath), $session['s2c']);
    }

    /**
     * 加密 WebSocket 推送消息；会话已失效时返回 null
     *
     * @param array<mixed> $msg
     */
    public static function encryptWs(string $sid, array $msg): ?string
    {
        $session = self::getSession($sid);
        if ($session === null) {
            return null;
        }
        $json = json_encode($msg, JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            return null;
        }
        return self::encrypt($json, self::wsAad($sid), $session['s2c']);
    }

    /**
     * 绑定 WebSocket 连接到会话 ID
     */
    public static function bindWs(int $fd, string $sid): bool
    {
        if (!self::isValidSid($sid) || self::getSession($sid) === null) {
            self::unbindWs($fd);
            return false;
        }
        Cache::put(self::WS_CACHE_PREFIX . $fd, $sid, self::WS_TTL);
        return true;
    }

    /**
     * 解绑 WebSocket 连接的加密会话
     */
    public static function unbindWs(int $fd): void
    {
        Cache::forget(self::WS_CACHE_PREFIX . $fd);
    }

    /**
     * 获取 WebSocket 连接绑定的会话 ID
     */
    public static function getWsSid(int $fd): ?string
    {
        $sid = Cache::get(self::WS_CACHE_PREFIX . $fd);
        return is_string($sid) && self::isValidSid($sid) ? $sid : null;
    }

    /**
     * 心跳时续期 WebSocket 绑定及其会话密钥
     */
    public static function refreshWs(int $fd): void
    {
        $sid = self::getWsSid($fd);
        if ($sid !== null) {
            Cache::put(self::WS_CACHE_PREFIX . $fd, $sid, self::WS_TTL);
            self::getSession($sid);
        }
    }

    public static function isValidSid(string $sid): bool
    {
        return (bool)preg_match('/^[a-f0-9]{32}$/', $sid);
    }

    public static function normalizeApiPath(string $path): string
    {
        $clean = trim(explode('?', $path, 2)[0], '/');
        if (stripos($clean, 'api/') === 0) {
            $clean = substr($clean, 4);
        }
        return strtolower(trim($clean, '/'));
    }

    public static function httpAad(string $sid, string $apiPath): string
    {
        return 'http:' . $sid . ':' . self::normalizeApiPath($apiPath);
    }

    public static function wsAad(string $sid): string
    {
        return 'ws:' . $sid;
    }

    public static function encrypt(string $plaintext, string $aad, string $key, ?string $nonce = null): string
    {
        $nonce ??= random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
        $cipher = sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($plaintext, $aad, $nonce, $key);
        return self::base64UrlEncode($nonce . $cipher);
    }

    public static function decrypt(string $encoded, string $aad, string $key): ?string
    {
        $raw = self::base64UrlDecode($encoded);
        $nonceLen = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
        $tagLen = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES;
        if ($raw === null || strlen($raw) < $nonceLen + $tagLen) {
            return null;
        }
        $nonce = substr($raw, 0, $nonceLen);
        $cipher = substr($raw, $nonceLen);
        try {
            $plain = sodium_crypto_aead_xchacha20poly1305_ietf_decrypt($cipher, $aad, $nonce, $key);
        } catch (SodiumException) {
            return null;
        }
        return $plain === false ? null : $plain;
    }

    public static function base64UrlEncode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function base64UrlDecode(string $encoded): ?string
    {
        if ($encoded === '' || !preg_match('/^[A-Za-z0-9_-]+$/', $encoded)) {
            return null;
        }
        $remainder = strlen($encoded) % 4;
        if ($remainder === 1) {
            return null;
        }
        if ($remainder > 0) {
            $encoded .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode(strtr($encoded, '-_', '+/'), true);
        return $decoded === false ? null : $decoded;
    }
}
