<?php

namespace App\Module;

use App\Models\User;
use App\Module\Interface\DooSo;
use App\Services\RequestContext;

class Doo
{
    private const DOO_INSTANCE = 'doo_instance';
    private const DOO_LANGUAGE = 'doo_language';
    private const DOO_TOKEN = 'doo_token';

    /**
     * 加载Doo实例与当前请求Token上下文
     * - 沿用首次加载语义；若 RequestContext::clean() 后重新调用，则会重新加载新 Token 与实例
     * @param $token
     * @param $language
     * @return DooSo
     */
    public static function load($token = null, $language = null): DooSo
    {
        self::loadTokenContext($token);
        return self::loadSo($language);
    }

    /**
     * 加载并缓存 doo.so FFI 实例（仅用于 License / userCreate / translate / md5s / macs / dooSN / dooVersion）
     * @param mixed $language
     * @return DooSo
     */
    private static function loadSo($language = null): DooSo
    {
        if (RequestContext::has(self::DOO_INSTANCE)) {
            return RequestContext::get(self::DOO_INSTANCE);
        }

        $request = request();
        if ($request && method_exists($request, 'header')) {
            $language = $language ?: Base::headerOrInput('language');
        }
        $instance = new DooSo($language);

        RequestContext::set(self::DOO_INSTANCE, $instance);
        RequestContext::set(self::DOO_LANGUAGE, $language);

        return $instance;
    }

    /**
     * 加载并缓存当前请求的 Token 上下文（PHP 侧 XChaCha20-Poly1305 解码，不与 doo.so 耦合）
     * @param mixed $token
     * @return array{userid: int, email: string, encrypt: string, expired_at: ?string, token: string}
     */
    private static function loadTokenContext(mixed $token = null): array
    {
        if (RequestContext::has(self::DOO_TOKEN)) {
            return RequestContext::get(self::DOO_TOKEN);
        }

        if ($token === null || $token === '') {
            $request = request();
            if ($request && method_exists($request, 'header')) {
                $token = Base::token();
            }
        }

        $decoded = is_string($token) && $token !== '' ? AuthToken::decode($token) : null;
        if ($decoded !== null) {
            $context = [
                'userid' => $decoded['userid'],
                'email' => $decoded['email'],
                'encrypt' => $decoded['encrypt'],
                'expired_at' => $decoded['expired_at'],
                'token' => $token,
            ];
        } else {
            $context = [
                'userid' => 0,
                'email' => '',
                'encrypt' => '',
                'expired_at' => null,
                'token' => '',
            ];
        }

        RequestContext::set(self::DOO_TOKEN, $context);
        return $context;
    }

    /**
     * License
     * @return array
     */
    public static function license(): array
    {
        return self::loadSo()->license();
    }

    /**
     * 获取License原文
     * @return string
     */
    public static function licenseContent(): string
    {
        if (config('dootask.system_license') == 'hidden') {
            return '';
        }
        $paths = [
            config_path("LICENSE"),
            config_path("license"),
            app_path("LICENSE"),
            app_path("license"),
        ];
        $content = "";
        foreach ($paths as $path) {
            if (file_exists($path)) {
                $content = file_get_contents($path);
                break;
            }
        }
        return $content;
    }

    /**
     * 保存License
     * @param $license
     */
    public static function licenseSave($license): void
    {
        self::loadSo()->licenseSave($license);
    }

    /**
     * 解析License取字段
     * @param $license
     * @return array
     */
    public static function licenseDecode($license): array
    {
        return self::loadSo()->licenseDecode($license);
    }

    /**
     * 校验 license 的 SN/MAC 是否与本机匹配。通过返回 null，否则返回错误文案。
     * @param array $info license 信息，含 people/sn/mac（mac 兼容数组或逗号串）
     * @return string|null
     */
    public static function licenseBindingError(array $info): ?string
    {
        $people = (int)($info['people'] ?? 0);
        if (!($people === 0 || $people > 3)) {
            return null;
        }
        if ((string)($info['sn'] ?? '') !== self::dooSN()) {
            return '终端SN与License不匹配';
        }
        $mac = $info['mac'] ?? [];
        $licenseMacs = array_filter(array_map('trim', is_array($mac) ? $mac : explode(',', (string)$mac)));
        $curMacs = self::macs();
        if ($licenseMacs && $curMacs && !array_intersect($licenseMacs, $curMacs)) {
            return '终端MAC与License不匹配';
        }
        return null;
    }

    /**
     * 当前会员ID（来自请求的token）
     * @return int
     */
    public static function userId(): int
    {
        return self::loadTokenContext()['userid'];
    }

    /**
     * token是否过期（来自请求的token）
     * @return bool
     */
    public static function userExpired(): bool
    {
        return AuthToken::isExpired(self::loadTokenContext()['expired_at']);
    }

    /**
     * token过期时间（来自请求的token）
     * @return string|null
     */
    public static function userExpiredAt(): ?string
    {
        return self::loadTokenContext()['expired_at'];
    }

    /**
     * 当前会员邮箱地址（来自请求的token）
     * @return string
     */
    public static function userEmail(): string
    {
        return self::loadTokenContext()['email'];
    }

    /**
     * 当前会员Encrypt（来自请求的token）
     * @return string
     */
    public static function userEncrypt(): string
    {
        return self::loadTokenContext()['encrypt'];
    }

    /**
     * 当前会员token（来自请求的token）
     * @return string
     */
    public static function userToken(): string
    {
        return self::loadTokenContext()['token'];
    }

    /**
     * 创建帐号
     * @param $email
     * @param $password
     * @return User|null
     */
    public static function userCreate($email, $password): User|null
    {
        return self::loadSo()->userCreate($email, $password);
    }

    /**
     * 生成token（编码token）
     * @param $userid
     * @param $email
     * @param $encrypt
     * @param int $days 有效时间（天）
     * @return string
     */
    public static function tokenEncode($userid, $email, $encrypt, int $days = 15): string
    {
        return AuthToken::encode((int)$userid, (string)$email, (string)$encrypt, $days);
    }

    /**
     * 解码token
     * @param $token
     * @return array
     */
    public static function tokenDecode($token): array
    {
        return AuthToken::decode($token) ?? [];
    }

    /**
     * 翻译
     * @param $text
     * @param ?string $lang
     * @return string
     */
    public static function translate($text, ?string $lang = ""): string
    {
        if (empty($lang)) {
            $lang = RequestContext::get(self::DOO_LANGUAGE);
        }
        return self::loadSo()->translate($text, $lang);
    }

    /**
     * 设置语言
     * @param int|string $lang 语言 或 会员ID
     * @return void
     */
    public static function setLanguage(int|string $lang): void
    {
        if (Base::isNumber($lang)) {
            $lang = User::find(intval($lang))?->lang ?: "";
        }
        RequestContext::set(self::DOO_LANGUAGE, $lang);
    }

    /**
     * 获取语言列表 或 语言名称
     * @param bool|string $lang
     * @return string|string[]
     */
    public static function getLanguages(bool|string $lang = false): array|string
    {
        $array = [
            "zh" => "简体中文",
            "zh-CHT" => "繁体中文",
            "en" => "英语",
            "ko" => "韩语",
            "ja" => "日语",
            "de" => "德语",
            "fr" => "法语",
            "id" => "印度尼西亚语",
            "ru" => "俄语",
        ];
        if ($lang !== false) {
            return $array[$lang] ?? "";
        }
        return $array;
    }

    /**
     * 检查语言是否存在
     * @param $lang
     * @return bool
     */
    public static function checkLanguage($lang): bool
    {
        return array_key_exists($lang, self::getLanguages());
    }

    /**
     * md5防破解
     * @param $text
     * @param string $password
     * @return string
     */
    public static function md5s($text, string $password = ""): string
    {
        return self::loadSo()->md5s($text, $password);
    }

    /**
     * 获取php容器mac地址组
     * @return array
     */
    public static function macs(): array
    {
        return self::loadSo()->macs();
    }

    /**
     * 获取当前SN
     * @return string
     */
    public static function dooSN(): string
    {
        return self::loadSo()->dooSN();
    }

    /**
     * 获取当前版本
     * @return string
     */
    public static function dooVersion(): string
    {
        return self::loadSo()->dooVersion();
    }
}
