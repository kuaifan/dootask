<?php

namespace App\Module;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Models\UserAccessToken;
use App\Models\UserDevice;
use App\Module\Interface\DooSo;
use App\Services\RequestContext;
use Cache;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * 个人访问令牌：用户在「设置 → 访问令牌」里自己创建，给 MCP 客户端、脚本等外部程序用。
 *
 * - 放在 `Authorization: Bearer <令牌>` 里使用，权限等同本人，但不能管理访问令牌、不能改密码 / 邮箱、注销帐号、管理登录设备；
 * - 背后按「令牌 + 当前帐号密钥」生成一个不记设备的登录 token，改密码后自动换新；
 * - 删除、过期、帐号停用后立即失效。
 */
class AccessToken
{
    /** 令牌前缀，用来和其他 Bearer 凭证区分 */
    public const PREFIX = 'dtp_';

    /** 每人最多保留的令牌数 */
    public const MAX_PER_USER = 20;

    /** 有效期最长天数（0 为永久） */
    public const MAX_EXPIRE_DAYS = 365;

    /** 令牌无效、过期，或帐号不能用 */
    public const RET_INVALID = -1;

    /** 访问令牌不能调用这个接口 */
    public const RET_DENIED = -4030;

    /** 访问令牌不能调用的接口：令牌管理、帐号安全相关 */
    private const FORBIDDEN = [
        'accesstoken/*',
        'apps/token',
        'users/logout',
        'users/editpass',
        'users/email/send',
        'users/email/edit',
        'users/delete/account',
        'users/device/*',
    ];

    /** 应用商店内部代理换票（dtp_ -> dta_）时携带的校验头，值为 md5(config('app.key')) */
    public const INTERNAL_APPSTORE_HEADER = 'X-Appstore-Key';

    /** 背后登录 token 的缓存时长（秒） */
    private const SESSION_TTL = 3600;

    /** 最近使用时间的更新间隔（秒） */
    private const TOUCH_INTERVAL = 60;

    private const CONTEXT_KEY = 'access_token_current';

    /**
     * 创建令牌，明文只在这里返回一次
     *
     * @param User $user
     * @param string $name
     * @param int $expireDays 0 为永久
     * @return array{0: UserAccessToken, 1: string}
     */
    public static function issue(User $user, string $name, int $expireDays): array
    {
        if ($user->bot) {
            throw new ApiException('机器人不能创建访问令牌');
        }
        $name = mb_substr(trim($name), 0, 100);
        if ($name === '') {
            throw new ApiException('请输入令牌名称');
        }
        if ($expireDays < 0 || $expireDays > self::MAX_EXPIRE_DAYS) {
            throw new ApiException('有效期超出允许范围');
        }
        if (UserAccessToken::whereUserid($user->userid)->count() >= self::MAX_PER_USER) {
            throw new ApiException('访问令牌数量已达上限');
        }
        $token = self::PREFIX . rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $row = UserAccessToken::createInstance([
            'userid' => $user->userid,
            'name' => $name,
            'token_hash' => UserAccessToken::hashToken($token),
            'token_suffix' => substr($token, -4),
            'expires_at' => $expireDays > 0 ? Carbon::now()->addDays($expireDays) : null,
        ]);
        $row->save();
        return [$row, $token];
    }

    /**
     * 取请求头里的访问令牌，没有返回空字符串
     *
     * @param Request $request
     * @return string
     */
    public static function fromRequest(Request $request): string
    {
        $token = trim((string)$request->bearerToken());
        return str_starts_with($token, self::PREFIX) ? $token : '';
    }

    /**
     * 校验访问令牌和接口，通过后以令牌主人的身份继续处理请求
     *
     * @param string $token
     * @param string $path 请求路径（如 api/project/lists）
     * @param Request|null $request 当前请求（用于校验应用商店内部代理换票头）
     * @return void
     */
    public static function authorize(string $token, string $path, ?Request $request = null): void
    {
        $row = UserAccessToken::whereTokenHash(UserAccessToken::hashToken($token))->first();
        $user = $row && !$row->isExpired() ? User::whereUserid($row->userid)->first() : null;
        if (!$user || $user->bot || $user->isDisable()) {
            throw new ApiException('访问令牌无效或已过期', [], self::RET_INVALID);
        }
        $path = trim(preg_replace('/^api\//', '', trim($path, '/')), '/');
        $allowAppstoreTokenExchange = $path === 'apps/token' && self::isTrustedAppstoreRequest($request);
        if (!$allowAppstoreTokenExchange) {
            foreach (self::FORBIDDEN as $pattern) {
                if (AppToken::matches($pattern, $path)) {
                    throw new ApiException('访问令牌不能调用此接口', ['path' => $path], self::RET_DENIED, false);
                }
            }
        }
        self::touch($row);
        $userToken = self::userToken($row, $user);
        RequestContext::set(self::CONTEXT_KEY, [
            'token' => $token,
            'userid' => $user->userid,
            'user_token' => $userToken,
        ]);
        Doo::load($userToken);
    }

    /**
     * 校验请求是否来自受信任的内部应用商店服务（校验 X-Appstore-Key == md5(APP_KEY)）
     *
     * @param Request|null $request
     * @return bool
     */
    private static function isTrustedAppstoreRequest(?Request $request): bool
    {
        if ($request === null) {
            return false;
        }
        $appKey = (string)config('app.key', '');
        if ($appKey === '') {
            return false;
        }
        $provided = trim((string)$request->header(self::INTERNAL_APPSTORE_HEADER, ''));
        if ($provided === '') {
            return false;
        }
        return hash_equals(md5($appKey), $provided);
    }

    /**
     * 当前请求使用的访问令牌信息，不是访问令牌请求时返回 null
     *
     * @return array{token: string, userid: int, user_token: string}|null
     */
    public static function current(): ?array
    {
        $current = RequestContext::get(self::CONTEXT_KEY);
        return is_array($current) ? $current : null;
    }

    /**
     * 背后的登录 token：不记设备，按帐号密钥区分，改密码后换新
     * - 这时 Doo 还没加载，用临时实例编码，避免把没有 token 的实例缓存进请求上下文
     *
     * @param UserAccessToken $row
     * @param User $user
     * @return string
     */
    private static function userToken(UserAccessToken $row, User $user): string
    {
        $key = 'access_token_session:' . $row->id . ':' . md5($user->email . '|' . $user->encrypt);
        return Cache::remember($key, self::SESSION_TTL, function () use ($user) {
            $userToken = (new DooSo())->tokenEncode($user->userid, $user->email, $user->encrypt, 1);
            Cache::put(UserDevice::ck(md5($userToken)), $user->userid, self::SESSION_TTL + 60);
            return $userToken;
        });
    }

    private static function touch(UserAccessToken $row): void
    {
        if ($row->last_used_at && $row->last_used_at->gt(Carbon::now()->subSeconds(self::TOUCH_INTERVAL))) {
            return;
        }
        $row->last_used_at = Carbon::now();
        $row->last_used_ip = Base::getIp() ?: null;
        $row->save();
    }
}
