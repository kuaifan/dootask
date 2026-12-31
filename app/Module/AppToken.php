<?php

namespace App\Module;

use App\Exceptions\ApiException;
use App\Services\RequestContext;
use Cache;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * 应用令牌：按「用户 + 应用」或「应用自身（后台服务）」签发给应用的凭证，代替用户登录 token。
 *
 * - 用户令牌（`dta_`，`scope = app`）：放在 `Authorization: Bearer <令牌>` 里使用，只能调用应用 `permissions` 声明过的接口；
 *   背后绑定签发时的登录会话，用户退出登录后随会话一起失效；
 * - 后台服务令牌（`dts_`，`scope = service`）：由插件后端凭 `APP_SECRET` 换取，无用户上下文，不冒充真人账号，
 *   只能调用应用 `service_permissions` 声明且主程序显式准入的接口；
 * - 应用卸载、重装、更新后安装标记变化，旧令牌一律失效。
 *
 * 另有桥接令牌（`scope = bridge`）：浏览器里 external 应用的桥接页（/bridge）自己用的凭证，不交给应用，
 * 只能调用桥接页要用的接口（选人、换应用令牌、转发主程序操作），见 AppBridge。
 */
class AppToken
{
    /** 用户委派应用令牌前缀，用来和其他 Bearer 凭证区分 */
    public const PREFIX = 'dta_';

    /** 应用后台服务令牌前缀（无用户上下文，凭 APP_SECRET 换取） */
    public const SERVICE_PREFIX = 'dts_';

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
    private const FORBIDDEN_PERMISSIONS = ['apps/token', 'apps/service_token', 'apps/launch', 'apps/launch/*', 'apps/bridge/*', 'users/logout'];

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
     * 凭应用独立密钥 APP_SECRET 签发后台服务令牌（无用户上下文，用于无人值守后台任务）
     *
     * @param string $appId
     * @param string $secret
     * @return array{token: string, expired_at: string, expires_in: int}
     */
    public static function issueService(string $appId, string $secret): array
    {
        $appId = trim($appId);
        $secret = trim($secret);
        if ($appId === '' || !Apps::isValidAppId($appId)) {
            throw new ApiException('参数错误');
        }
        if ($secret === '') {
            throw new ApiException('密钥无效');
        }
        $expect = Apps::appSecret($appId);
        if ($expect === '' || !hash_equals($expect, $secret)) {
            throw new ApiException('密钥无效');
        }
        $mark = Apps::installMark($appId);
        if ($mark === null) {
            throw new ApiException('应用不存在');
        }
        if (empty(self::servicePermissions($appId))) {
            throw new ApiException('应用未声明后台权限', [], self::RET_DENIED);
        }
        $token = self::SERVICE_PREFIX . bin2hex(random_bytes(24));
        Cache::put(self::cacheKey($token), [
            'userid' => 0,
            'appid' => $appId,
            'user_token' => '',
            'install_mark' => $mark,
            'scope' => 'service',
        ], self::TTL);
        return [
            'token' => $token,
            'expired_at' => Carbon::now()->addSeconds(self::TTL)->toDateTimeString(),
            'expires_in' => self::TTL,
        ];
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
        $appId = trim($appId);
        if (!Apps::isValidAppId($appId)) {
            throw new ApiException('应用不存在', [], 0, false);
        }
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
        return str_starts_with($token, self::PREFIX) || str_starts_with($token, self::SERVICE_PREFIX) ? $token : '';
    }

    /**
     * 校验应用令牌和接口权限，通过后以令牌对应的用户身份或应用服务身份继续处理请求
     *
     * @param string $token
     * @param string $path 请求路径（如 api/project/lists）
     * @return void
     */
    public static function authorize(string $token, string $path): void
    {
        $cacheKey = self::cacheKey($token);
        $payload = Cache::get($cacheKey);
        if (!is_array($payload) || self::installMark($payload['appid']) !== $payload['install_mark']) {
            throw new ApiException('应用令牌无效或已过期', [], self::RET_INVALID);
        }
        $scope = $payload['scope'] ?? 'app';
        $isServiceToken = str_starts_with($token, self::SERVICE_PREFIX);
        if (($scope === 'service') !== $isServiceToken) {
            throw new ApiException('应用令牌无效或已过期', [], self::RET_INVALID);
        }
        $userToken = (string)($payload['user_token'] ?? '');
        if (!$isServiceToken) {
            // 升级切换 AuthToken v2 后，若旧缓存仍持有空值或 3DES 等非法 user_token，主动失效以便微应用重新换票
            if ($userToken === '' || !str_starts_with($userToken, AuthToken::PREFIX) || AuthToken::decode($userToken) === null) {
                Cache::forget($cacheKey);
                throw new ApiException('应用令牌无效或已过期', [], self::RET_INVALID);
            }
        }
        $path = trim(preg_replace('/^api\//', '', trim($path, '/')), '/');
        if ($scope === 'service') {
            $allowed = self::allowsService($payload['appid'], $path);
        } else {
            $allowed = $scope === 'bridge' ? in_array($path, self::BRIDGE_PERMISSIONS) : self::allows($payload['appid'], $path);
        }
        if (!$allowed) {
            throw new ApiException('应用没有调用此接口的权限', ['path' => $path], self::RET_DENIED, false);
        }
        RequestContext::set(self::CONTEXT_KEY, [
            'token' => $token,
            'userid' => (int)($payload['userid'] ?? 0),
            'appid' => $payload['appid'],
            'user_token' => $userToken,
            'scope' => $scope,
        ]);
        if ($scope !== 'service') {
            Doo::load($userToken);
        }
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
     * 当前请求是否为合法的应用后台服务令牌；传入 $path 时同时复核该接口是否在应用的 service_permissions 中
     *
     * @param string|null $path 不带 api/ 前缀的接口路径
     * @return bool
     */
    public static function isService(?string $path = null): bool
    {
        $current = self::current();
        if ($current === null || ($current['scope'] ?? '') !== 'service') {
            return false;
        }
        if ($path === null) {
            return true;
        }
        $normalized = trim(preg_replace('/^\/?api\//', '', trim($path)), '/');
        return self::allowsService($current['appid'], $normalized);
    }

    /**
     * 当前后台服务令牌所属的应用 ID，非服务令牌请求返回空字符串
     */
    public static function serviceAppId(): string
    {
        $current = self::current();
        return $current !== null && ($current['scope'] ?? '') === 'service' ? (string)$current['appid'] : '';
    }

    /**
     * 应用是否能代表当前用户调用这个接口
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
     * 应用是否能在无人值守后台调用这个接口（只认 service_permissions，不含用户默认权限）
     *
     * @param string $appId
     * @param string $path 不带 api/ 前缀的接口路径
     * @return bool
     */
    public static function allowsService(string $appId, string $path): bool
    {
        foreach (self::FORBIDDEN_PERMISSIONS as $pattern) {
            if (self::matches($pattern, $path)) {
                return false;
            }
        }
        foreach (self::servicePermissions($appId) as $pattern) {
            if (self::matches($pattern, $path)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 应用声明的用户委派接口权限
     *
     * @param string $appId
     * @return string[]
     */
    public static function permissions(string $appId): array
    {
        return self::normalizePermissions(Apps::packageConfig($appId)['permissions'] ?? []);
    }

    /**
     * 应用声明的后台服务接口权限
     *
     * @param string $appId
     * @return string[]
     */
    public static function servicePermissions(string $appId): array
    {
        return self::normalizePermissions(Apps::packageConfig($appId)['service_permissions'] ?? []);
    }

    /**
     * @param mixed $raw
     * @return string[]
     */
    private static function normalizePermissions($raw): array
    {
        $list = [];
        foreach ((array)$raw as $item) {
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
