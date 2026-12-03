<?php

namespace App\Module;

use App\Exceptions\ApiException;
use App\Services\RequestContext;
use Cache;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * 应用令牌：按「用户 + 应用」签发给应用的凭证，代替用户登录 token。
 *
 * - 放在 `Authorization: Bearer <令牌>` 里使用，只能调用应用 `permissions` 声明过的接口；
 * - 令牌背后绑定签发时的登录会话，用户退出登录后随会话一起失效；
 * - 应用卸载、重装、更新后安装标记变化，旧令牌失效。
 *
 * 另有桥接令牌（`scope = bridge`）：浏览器里 external 应用的桥接页（/bridge）自己用的凭证，不交给应用，
 * 只能调用桥接页要用的接口（选人、换应用令牌、转发主程序操作），见 AppBridge。
 */
class AppToken
{
    /** 令牌前缀，用来和其他 Bearer 凭证区分 */
    public const PREFIX = 'dta_';

    /** 有效期（秒） */
    public const TTL = 7200;

    /** 桥接令牌有效期（秒），每次换应用令牌时顺延 */
    public const BRIDGE_TTL = 604800;

    /** 应用令牌校验没通过（令牌无效、过期、应用已卸载） */
    public const RET_INVALID = -1;

    /** 应用令牌没有这个接口的权限 */
    public const RET_DENIED = -4030;

    /** 不用声明就能调用的接口 */
    private const DEFAULT_PERMISSIONS = ['users/info', 'users/basic'];

    /** 声明了也不能调用的接口 */
    private const FORBIDDEN_PERMISSIONS = ['apps/token', 'apps/launch', 'apps/launch/*', 'apps/bridge/*', 'users/logout'];

    /** 桥接令牌能调用的接口：选人弹窗、换应用令牌、转发主程序操作 */
    private const BRIDGE_PERMISSIONS = ['users/info', 'users/basic', 'users/search', 'project/lists', 'contacts/departments', 'apps/bridge/token', 'apps/bridge/command'];

    /** 应用商店是主程序自带的，接口权限写在这里：它要替用户换取其他应用的令牌（`doo app call`） */
    private const APPSTORE_PERMISSIONS = ['apps/token'];

    private const CONTEXT_KEY = 'app_token_current';

    /**
     * 给当前登录用户签发某个应用的令牌
     *
     * @param int $userid
     * @param string $appId
     * @return array{token: string, expired_at: string, expires_in: int}
     */
    public static function issue(int $userid, string $appId): array
    {
        return self::create($userid, $appId, Doo::userToken());
    }

    /**
     * 按登录会话签发令牌
     *
     * @param int $userid
     * @param string $appId
     * @param string $userToken 令牌背后的登录 token
     * @param string $scope app：应用令牌；bridge：桥接令牌
     * @return array{token: string, expired_at: string, expires_in: int}
     */
    public static function create(int $userid, string $appId, string $userToken, string $scope = 'app'): array
    {
        $mark = self::installMark($appId);
        if ($mark === null) {
            Apps::isInstalledThrow($appId);
            throw new ApiException('应用不存在');
        }
        if ($userToken === '') {
            throw new ApiException('请登录后继续...', [], -1);
        }
        $ttl = $scope === 'bridge' ? self::BRIDGE_TTL : self::TTL;
        $token = self::PREFIX . bin2hex(random_bytes(24));
        Cache::put(self::cacheKey($token), [
            'userid' => $userid,
            'appid' => $appId,
            'user_token' => $userToken,
            'install_mark' => $mark,
            'scope' => $scope,
        ], $ttl);
        return [
            'token' => $token,
            'expired_at' => Carbon::now()->addSeconds($ttl)->toDateTimeString(),
            'expires_in' => $ttl,
        ];
    }

    /**
     * 顺延当前请求的桥接令牌
     *
     * @return void
     */
    public static function touchBridge(): void
    {
        $current = self::current();
        if ($current === null || $current['scope'] !== 'bridge') {
            return;
        }
        $key = self::cacheKey($current['token']);
        $payload = Cache::get($key);
        if (is_array($payload)) {
            Cache::put($key, $payload, self::BRIDGE_TTL);
        }
    }

    /**
     * 取请求头里的应用令牌，没有返回空字符串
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
     * 校验应用令牌和接口权限，通过后以令牌对应的用户身份继续处理请求
     *
     * @param string $token
     * @param string $path 请求路径（如 api/project/lists）
     * @return void
     */
    public static function authorize(string $token, string $path): void
    {
        $payload = Cache::get(self::cacheKey($token));
        if (!is_array($payload) || self::installMark($payload['appid']) !== $payload['install_mark']) {
            throw new ApiException('应用令牌无效或已过期', [], self::RET_INVALID);
        }
        $path = trim(preg_replace('/^api\//', '', trim($path, '/')), '/');
        $scope = $payload['scope'] ?? 'app';
        $allowed = $scope === 'bridge' ? in_array($path, self::BRIDGE_PERMISSIONS) : self::allows($payload['appid'], $path);
        if (!$allowed) {
            throw new ApiException('应用没有调用此接口的权限', ['path' => $path], self::RET_DENIED, false);
        }
        RequestContext::set(self::CONTEXT_KEY, [
            'token' => $token,
            'userid' => $payload['userid'],
            'appid' => $payload['appid'],
            'user_token' => $payload['user_token'],
            'scope' => $scope,
        ]);
        Doo::load($payload['user_token']);
    }

    /**
     * 当前请求使用的应用令牌信息，不是应用令牌请求时返回 null
     *
     * @return array{token: string, userid: int, appid: string, user_token: string, scope: string}|null
     */
    public static function current(): ?array
    {
        $current = RequestContext::get(self::CONTEXT_KEY);
        return is_array($current) ? $current : null;
    }

    /**
     * 应用是否能调用这个接口
     *
     * @param string $appId
     * @param string $path 不带 api/ 前缀的接口路径
     * @return bool
     */
    public static function allows(string $appId, string $path): bool
    {
        if ($appId === 'appstore') {
            return in_array($path, array_merge(self::DEFAULT_PERMISSIONS, self::APPSTORE_PERMISSIONS));
        }
        foreach (self::FORBIDDEN_PERMISSIONS as $pattern) {
            if (self::matches($pattern, $path)) {
                return false;
            }
        }
        $permissions = array_merge(self::DEFAULT_PERMISSIONS, self::permissions($appId));
        foreach ($permissions as $pattern) {
            if (self::matches($pattern, $path)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 应用声明的接口权限
     *
     * @param string $appId
     * @return string[]
     */
    public static function permissions(string $appId): array
    {
        $list = [];
        foreach ((array)(Apps::packageConfig($appId)['permissions'] ?? []) as $item) {
            if (!is_string($item)) {
                continue;
            }
            $item = trim(preg_replace('/^\/?api\//', '', trim($item)), '/');
            if ($item !== '' && !in_array($item, $list)) {
                $list[] = $item;
            }
        }
        return $list;
    }

    /**
     * 接口路径是否匹配权限写法，`*` 匹配一段
     *
     * @param string $pattern
     * @param string $path
     * @return bool
     */
    public static function matches(string $pattern, string $path): bool
    {
        $patternParts = explode('/', $pattern);
        $pathParts = explode('/', $path);
        if (count($patternParts) !== count($pathParts)) {
            return false;
        }
        foreach ($patternParts as $i => $part) {
            if ($part !== '*' && $part !== $pathParts[$i]) {
                return false;
            }
        }
        return true;
    }

    /**
     * 安装标记，应用商店固定
     *
     * @param string $appId
     * @return string|null
     */
    private static function installMark(string $appId): ?string
    {
        return $appId === 'appstore' ? 'appstore' : Apps::installMark($appId);
    }

    private static function cacheKey(string $token): string
    {
        return 'app_token:' . hash('sha256', $token);
    }
}
