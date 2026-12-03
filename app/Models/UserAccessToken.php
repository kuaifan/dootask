<?php

namespace App\Models;

/**
 * 个人访问令牌：用户自己创建，给 MCP 客户端、脚本等外部程序以本人身份调用接口
 *
 * @property int $id
 * @property int $userid
 * @property string $name
 * @property string $token_hash
 * @property string $token_suffix
 * @property \Illuminate\Support\Carbon|null $expires_at
 * @property \Illuminate\Support\Carbon|null $last_used_at
 * @property string|null $last_used_ip
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class UserAccessToken extends AbstractModel
{
    protected $table = 'user_access_tokens';

    protected $hidden = ['token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'last_used_at' => 'datetime',
    ];

    /**
     * 令牌是 256 位随机值，SHA-256 足以防暴力破解，每个请求都要校验，不用 bcrypt
     *
     * @param string $token
     * @return string
     */
    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    /**
     * 列表展示用的字段
     *
     * @return array
     */
    public function summary(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'token_suffix' => $this->token_suffix,
            'expires_at' => $this->expires_at?->toDateTimeString(),
            'expired' => $this->isExpired(),
            'last_used_at' => $this->last_used_at?->toDateTimeString(),
            'last_used_ip' => $this->last_used_ip,
            'created_at' => $this->created_at?->toDateTimeString(),
        ];
    }
}
