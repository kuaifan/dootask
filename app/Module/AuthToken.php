<?php

namespace App\Module;

use Carbon\Carbon;
use RuntimeException;
use SodiumException;
use Throwable;

/**
 * 登录令牌编解码（XChaCha20-Poly1305 AEAD）
 *
 * - 密钥由 config('app.key') 动态派生 32 字节专用密钥（不在静态属性中缓存，Swoole 常驻安全）
 * - 每次签发使用 24 字节真随机 nonce 与固定 AAD，杜绝确定性加密与跨场景混淆
 * - 输出 URL 安全格式：dtv2.<base64url(nonce || ciphertext)>
 */
class AuthToken
{
    public const PREFIX = 'dtv2.';

    private const AAD = 'dootask:auth-token:v2';

    private const KEY_CONTEXT = 'dootask:auth-token:v2:';

    /**
     * 签发登录令牌
     *
     * @param int $userid
     * @param string $email
     * @param string $encrypt
     * @param int $days 有效天数；<= 0 表示永不过期（如机器人令牌）
     * @return string
     */
    public static function encode(int $userid, string $email, string $encrypt, int $days = 15): string
    {
        $key = self::deriveKey();
        if ($key === null) {
            throw new RuntimeException('APP_KEY 未配置，无法签发登录令牌');
        }

        $payload = [
            'userid' => $userid,
            'email' => $email,
            'encrypt' => $encrypt,
            'expired_at' => $days > 0 ? Carbon::now()->addDays($days)->toDateTimeString() : null,
        ];
        $plaintext = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $nonce = random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);

        try {
            $ciphertext = sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($plaintext, self::AAD, $nonce, $key);
        } finally {
            sodium_memzero($key);
        }

        return self::PREFIX . self::base64UrlEncode($nonce . $ciphertext);
    }

    /**
     * 解码并校验登录令牌；任何非法、篡改、密钥不匹配或旧格式令牌一律返回 null
     *
     * @param mixed $token
     * @return array{userid: int, email: string, encrypt: string, expired_at: ?string}|null
     */
    public static function decode(mixed $token): ?array
    {
        if (!is_string($token) || !str_starts_with($token, self::PREFIX)) {
            return null;
        }

        $encoded = substr($token, strlen(self::PREFIX));
        $raw = self::base64UrlDecode($encoded);
        $nonceLen = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
        $tagLen = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES;
        if ($raw === null || strlen($raw) <= $nonceLen + $tagLen) {
            return null;
        }

        $key = self::deriveKey();
        if ($key === null) {
            return null;
        }

        $nonce = substr($raw, 0, $nonceLen);
        $ciphertext = substr($raw, $nonceLen);

        try {
            $plaintext = sodium_crypto_aead_xchacha20poly1305_ietf_decrypt($ciphertext, self::AAD, $nonce, $key);
        } catch (SodiumException) {
            return null;
        } finally {
            sodium_memzero($key);
        }

        if (!is_string($plaintext) || $plaintext === '') {
            return null;
        }

        $data = json_decode($plaintext, true);
        if (!is_array($data)) {
            return null;
        }

        if (!isset($data['userid']) || !is_int($data['userid']) || $data['userid'] <= 0) {
            return null;
        }
        if (!isset($data['email']) || !is_string($data['email'])) {
            return null;
        }
        if (!isset($data['encrypt']) || !is_string($data['encrypt'])) {
            return null;
        }
        if (!array_key_exists('expired_at', $data)) {
            return null;
        }
        $expiredAt = $data['expired_at'];
        if ($expiredAt !== null && (!is_string($expiredAt) || $expiredAt === '')) {
            return null;
        }

        return [
            'userid' => $data['userid'],
            'email' => $data['email'],
            'encrypt' => $data['encrypt'],
            'expired_at' => $expiredAt,
        ];
    }

    /**
     * 判断令牌是否已过期（null 表示永不过期）
     *
     * @param string|null $expiredAt
     * @return bool
     */
    public static function isExpired(?string $expiredAt): bool
    {
        if ($expiredAt === null || $expiredAt === '') {
            return false;
        }
        try {
            return Carbon::parse($expiredAt)->isBefore(Carbon::now());
        } catch (Throwable) {
            return true;
        }
    }

    /**
     * 从 config('app.key') 动态派生 32 字节专用密钥
     */
    private static function deriveKey(): ?string
    {
        $appKey = config('app.key');
        if (!is_string($appKey) || trim($appKey) === '') {
            return null;
        }
        return hash('sha256', self::KEY_CONTEXT . $appKey, true);
    }

    private static function base64UrlEncode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $encoded): ?string
    {
        if ($encoded === '' || preg_match('/^[A-Za-z0-9_-]+$/', $encoded) !== 1) {
            return null;
        }
        $remainder = strlen($encoded) % 4;
        if ($remainder === 1) {
            return null;
        }
        $padded = $remainder > 0 ? $encoded . str_repeat('=', 4 - $remainder) : $encoded;
        $decoded = base64_decode(strtr($padded, '-_', '+/'), true);
        if ($decoded === false || self::base64UrlEncode($decoded) !== $encoded) {
            return null;
        }
        return $decoded;
    }
}
