<?php

namespace App\Module;

use App\Exceptions\ApiException;
use App\Models\Setting;
use App\Models\User;
use App\Models\UserDepartment;
use App\Services\RequestContext;
use Symfony\Component\Yaml\Yaml;
use App\Module\Base;
use App\Module\Ihttp;

class Apps
{
    /**
     * 校验应用 ID 合法性，防止路径穿越（仅允许单段安全标识，禁止 /、\、..、. 及空字节）。
     *
     * @param string $appId
     * @return bool
     */
    public static function isValidAppId(string $appId): bool
    {
        if ($appId === '' || $appId === '.' || strlen($appId) > 128) {
            return false;
        }
        if (str_contains($appId, '..')) {
            return false;
        }
        return preg_match('/\A[A-Za-z0-9._-]+\z/', $appId) === 1;
    }

    /**
     * 判断应用是否已安装
     *
     * @param string $appId 应用ID（名称）
     * @return bool 如果应用已安装返回 true，否则返回 false
     */
    public static function isInstalled(string $appId): bool
    {
        if ($appId === 'appstore') {
            return true;
        }
        if (!self::isValidAppId($appId)) {
            return false;
        }

        $key = 'app_installed_' . $appId;
        if (RequestContext::has($key)) {
            return (bool) RequestContext::get($key, false);
        }

        return RequestContext::save($key, self::loadInstalledConfig($appId) !== null);
    }

    /**
     * 判断应用是否已安装，如果未安装则抛出异常
     * @param string $appId
     * @return void
     */
    public static function isInstalledThrow(string $appId): void
    {
        if (!self::isInstalled($appId)) {
            $name = match ($appId) {
                'ai' => 'AI Assistant',
                'face' => 'Face check-in',
                'appstore' => 'AppStore',
                'approve' => 'Approval',
                'office' => 'OnlyOffice',
                'drawio' => 'Drawio',
                'minder' => 'Minder',
                'manticore' => 'Manticore Search',
                default => $appId,
            };
            throw new ApiException("应用「{$name}」未安装", [], 0, false);
        }
    }

    /**
     * appstore 目录下的绝对路径（统一 docker/appstore 前缀）。
     *
     * @param string $relative 相对 docker/appstore 的路径
     * @return string
     */
    private static function appstorePath(string $relative): string
    {
        return base_path('docker/appstore/' . ltrim($relative, '/'));
    }

    /**
     * 读取并校验某应用的 appstore config.yml；仅当文件存在且 status=installed 时返回解析后的配置数组。
     *
     * @param string $appId
     * @return array|null
     */
    private static function loadInstalledConfig(string $appId): ?array
    {
        if ($appId === '' || $appId === 'appstore' || !self::isValidAppId($appId)) {
            return null;
        }
        $configFile = self::appstorePath("config/{$appId}/config.yml");
        if (!is_file($configFile) || !is_readable($configFile)) {
            return null;
        }
        try {
            $config = Yaml::parseFile($configFile);
        } catch (\Throwable) {
            return null;
        }
        if (!is_array($config) || ($config['status'] ?? '') !== 'installed') {
            return null;
        }
        return $config;
    }

    /**
     * 已安装应用的安装标记：每次安装、更新都会变，用来让旧的应用令牌失效。
     *
     * @param string $appId
     * @return string|null 未安装返回 null
     */
    public static function installMark(string $appId): ?string
    {
        if (!self::isValidAppId($appId)) {
            return null;
        }
        $config = self::loadInstalledConfig($appId);
        if ($config === null) {
            return null;
        }
        return ($config['install_version'] ?? '') . '#' . ($config['install_num'] ?? '') . '#' . ($config['install_at'] ?? '');
    }

    /**
     * 读取已安装应用的包配置：以应用根目录 config.yml 为底，按同名键用版本目录
     * （docker/appstore/apps/{appid}/{version}/config.yml）整体覆盖；
     * 与应用商店一致，先用安装参数（缺省取包里 .env 的默认值）替换 `${字段名}`。
     *
     * @param string $appId
     * @return array|null 未安装或读不到返回 null
     */
    public static function packageConfig(string $appId): ?array
    {
        if (!self::isValidAppId($appId)) {
            return null;
        }
        $key = 'app_package_config_' . $appId;
        if (RequestContext::has($key)) {
            return RequestContext::get($key);
        }
        $result = null;
        $config = self::loadInstalledConfig($appId);
        $version = trim((string)($config['install_version'] ?? ''));
        $validVersion = $version !== ''
            && $version !== '.'
            && !str_contains($version, '..')
            && !str_contains($version, '/')
            && !str_contains($version, '\\')
            && !str_contains($version, "\0");
        if ($validVersion) {
            $params = self::readEnvDefaults(self::appstorePath("apps/{$appId}/{$version}/.env"));
            foreach ((array)($config['params'] ?? []) as $name => $value) {
                $params[$name] = is_scalar($value) ? (string)$value : '';
            }
            $root = self::parsePackageConfigFile(self::appstorePath("apps/{$appId}/config.yml"), $params);
            if ($root !== null) {
                // upgrade_notice 仅版本目录生效，不从根目录继承
                unset($root['upgrade_notice']);
            }
            $ver = self::parsePackageConfigFile(self::appstorePath("apps/{$appId}/{$version}/config.yml"), $params);
            if ($root !== null || $ver !== null) {
                $result = array_replace($root ?? [], $ver ?? []);
            }
        }
        return RequestContext::save($key, $result);
    }

    /**
     * 读取并解析单个包 config.yml（带 `${字段名}` 参数替换）
     *
     * @param string $file
     * @param array<string, string> $params
     * @return array|null
     */
    private static function parsePackageConfigFile(string $file, array $params): ?array
    {
        if (!is_readable($file)) {
            return null;
        }
        try {
            $parsed = Yaml::parse(self::substituteParams((string)file_get_contents($file), $params));
            return is_array($parsed) ? $parsed : null;
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * 已安装的应用 ID（不含应用商店）
     *
     * @return string[]
     */
    public static function installedIds(): array
    {
        $list = [];
        foreach (glob(self::appstorePath('config/*/config.yml')) ?: [] as $file) {
            $appId = basename(dirname($file));
            if (self::loadInstalledConfig($appId) !== null) {
                $list[] = $appId;
            }
        }
        return $list;
    }

    /**
     * 应用页面所在的域名（origin）：包配置登记的 origins 加上各入口地址的域名，同前端 microapp/config.ts
     *
     * @param string $appId
     * @return string[]
     */
    public static function origins(string $appId): array
    {
        $pkg = self::packageConfig($appId) ?? [];
        $urls = (array)($pkg['origins'] ?? []);
        foreach ((array)($pkg['menu_items'] ?? []) as $menu) {
            if (is_array($menu) && is_string($menu['url'] ?? null)) {
                $urls[] = $menu['url'];
            }
        }
        $server = parse_url(Base::getSchemeAndHost());
        $list = [];
        foreach ($urls as $url) {
            if (!is_string($url)) {
                continue;
            }
            // `:端口/路径` 是主程序所在主机的另一个端口
            $url = preg_replace_callback('/^:(\d+)/', fn($m) => ($server['scheme'] ?? 'http') . '://' . ($server['host'] ?? '') . ':' . $m[1], ltrim(trim($url), '/'));
            $origin = self::originOf(str_replace('{system_base_url}', Base::getSchemeAndHost(), $url));
            if ($origin !== null && !in_array($origin, $list)) {
                $list[] = $origin;
            }
        }
        return $list;
    }

    /**
     * 地址的 origin（协议 + 主机 + 非默认端口），不是 http(s) 绝对地址返回 null
     *
     * @param string $url
     * @return string|null
     */
    public static function originOf(string $url): ?string
    {
        $parts = parse_url($url);
        $scheme = strtolower($parts['scheme'] ?? '');
        if (!in_array($scheme, ['http', 'https']) || empty($parts['host'])) {
            return null;
        }
        $port = $parts['port'] ?? null;
        $default = $scheme === 'https' ? 443 : 80;
        return $scheme . '://' . strtolower($parts['host']) . ($port && $port != $default ? ':' . $port : '');
    }

    /**
     * 读取包里 .env 的默认参数。
     *
     * @param string $file
     * @return array<string, string>
     */
    private static function readEnvDefaults(string $file): array
    {
        $params = [];
        if (!is_readable($file)) {
            return $params;
        }
        foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) {
                continue;
            }
            [$name, $value] = array_map('trim', explode('=', $line, 2));
            if (strlen($value) >= 2 && ($value[0] === '"' || $value[0] === "'") && str_ends_with($value, $value[0])) {
                $value = substr($value, 1, -1);
            }
            $params[$name] = $value;
        }
        return $params;
    }

    /**
     * 按 compose 写法替换 `${NAME}`、`${NAME:-默认值}`、`${NAME-默认值}`；没有值也没有默认值的保留原文（同应用商店）。
     *
     * @param string $content
     * @param array<string, string> $params
     * @return string
     */
    private static function substituteParams(string $content, array $params): string
    {
        return preg_replace_callback('/\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?-)([^}]*))?\}/', function ($m) use ($params) {
            $name = $m[1];
            $operator = $m[2] ?? '';
            if (array_key_exists($name, $params)) {
                $value = $params[$name];
                if ($operator === ':-' && $value === '') {
                    return $m[3];
                }
                return $value;
            }
            return $operator !== '' ? $m[3] : $m[0];
        }, $content);
    }

    /**
     * 插件 menu_items.visible_to 转成角标用的可见范围：没写是所有人，空值谁都看不到。
     *
     * @param mixed $value
     * @return array
     */
    private static function pluginMenuVisible($value): array
    {
        if ($value === null) {
            return ['all'];
        }
        $list = array_values(array_filter(array_map('trim', explode(',', (string)$value)), fn($item) => $item !== ''));
        return in_array('all', $list) ? ['all'] : $list;
    }

    /**
     * 获取（必要时生成并持久化）应用的独立密钥 APP_SECRET。
     *
     * 与全局 APP_KEY 不同，APP_SECRET 每个已安装应用独立、唯一，持久化在应用自身的
     * docker/appstore/config/{appid}/config.yml（与其它每应用安装参数同源），
     * 由 appstore 安装链路按内置 compose 变量 APP_SECRET 注入插件容器。
     * 此处主程序侧负责生成/持久化与校验；首次需要时若不存在则惰性生成，保证主程序可独立验证。
     *
     * @param string $appId 应用ID
     * @return string 应用密钥；应用未安装或非插件应用时返回空字符串
     */
    public static function appSecret(string $appId): string
    {
        if (!self::isValidAppId($appId)) {
            return '';
        }
        $config = self::loadInstalledConfig($appId);
        if ($config === null) {
            return '';
        }
        $secret = trim((string)($config['app_secret'] ?? ''));
        if ($secret !== '') {
            return $secret;
        }
        // 首次需要时生成并持久化（按 appid 唯一）
        $secret = Base::generatePassword(48);
        $config['app_secret'] = $secret;
        try {
            file_put_contents(self::appstorePath("config/{$appId}/config.yml"), Yaml::dump($config, 4, 2));
        } catch (\Throwable $e) {
            info('[app_badge] persist app_secret fail', ['appid' => $appId, 'error' => $e->getMessage()]);
            return '';
        }
        return $secret;
    }

    /**
     * 解析应用的菜单角标配置（菜单 key 列表与各自的可见范围）。
     *
     * 同时覆盖两类应用：
     *  - 插件应用：读取 docker/appstore/apps/{appid}/{version}/config.yml 的 menu_items
     *  - 自定义微应用：读取 microapp_menu 设置
     *
     * @param string $appId 应用ID
     * @return array|null ['source'=>'plugin'|'custom', 'menus'=>[['key'=>string,'visible'=>array,'badge_clear_on_open'=>bool], ...]]；应用不存在返回 null
     */
    public static function appMenuConfig(string $appId): ?array
    {
        $appId = trim($appId);
        if ($appId === '') {
            return null;
        }
        // 插件应用
        $config = self::loadInstalledConfig($appId);
        if ($config !== null) {
            return [
                'source' => 'plugin',
                'menus' => self::readPluginMenus($appId),
            ];
        }
        // 自定义微应用
        $apps = Base::setting('microapp_menu');
        if (is_array($apps)) {
            foreach ($apps as $app) {
                if (!is_array($app) || trim((string)($app['id'] ?? '')) !== $appId) {
                    continue;
                }
                $appVisibleDefault = $app['visible_to'] ?? 'admin';
                $menus = [];
                foreach (($app['menu_items'] ?? []) as $menu) {
                    if (!is_array($menu)) {
                        continue;
                    }
                    $menus[] = [
                        'key' => trim((string)($menu['key'] ?? '')),
                        'visible' => Setting::normalizeCustomMicroVisible($menu['visible_to'] ?? $appVisibleDefault),
                        'badge_clear_on_open' => !isset($menu['badge_clear_on_open']) || (bool)$menu['badge_clear_on_open'],
                    ];
                }
                return ['source' => 'custom', 'menus' => $menus];
            }
        }
        return null;
    }

    /**
     * 读取插件包 config.yml 的菜单配置。
     *
     * @param string $appId
     * @return array
     */
    private static function readPluginMenus(string $appId): array
    {
        $pkg = self::packageConfig($appId);
        $menus = [];
        foreach ((array)($pkg['menu_items'] ?? []) as $menu) {
            if (!is_array($menu)) {
                continue;
            }
            $menus[] = [
                'key' => trim((string)($menu['key'] ?? '')),
                'visible' => self::pluginMenuVisible($menu['visible_to'] ?? null),
                'badge_clear_on_open' => (bool)($menu['badge_clear_on_open'] ?? true),
            ];
        }
        if (empty($menus)) {
            // 读不到包配置（权限/缺失）时退化为单一默认菜单，仍可对第一个菜单设角标
            $menus[] = ['key' => '', 'visible' => ['all'], 'badge_clear_on_open' => false];
        }
        return $menus;
    }

    /**
     * 构建 appstore 用户生命周期 Hook 的纯数组快照载荷（不携带 Eloquent 模型实例，适合跨事务/异步 Task 传递）。
     *
     * @param User $user 用户对象
     * @param string $eventType 事件类型: onboard, restore, offboarded, delete, profile_update, admin_update
     * @param array $changedFields 变更字段列表（仅 user_update 时有值）
     * @return array<string, mixed>
     */
    public static function buildUserHookPayload(User $user, string $eventType = '', array $changedFields = []): array
    {
        // 获取用户部门信息
        $departments = [];
        if (!empty($user->department)) {
            $deptIds = is_array($user->department)
                ? $user->department
                : array_filter(explode(',', $user->department));
            if (!empty($deptIds)) {
                $deptList = UserDepartment::whereIn('id', $deptIds)->get(['id', 'name']);
                foreach ($deptList as $dept) {
                    $departments[] = [
                        'id' => (string) $dept->id,
                        'name' => (string) $dept->name,
                    ];
                }
            }
        }

        return [
            'user' => [
                'id' => (string) $user->userid,
                'email' => (string) $user->email,
                'name' => (string) $user->nickname,
                'role' => $user->isAdmin() ? 'admin' : 'normal',
                'tel' => (string) ($user->tel ?? ''),
                'profession' => (string) ($user->profession ?? ''),
                'birthday' => $user->birthday ? (string) $user->birthday : '',
                'address' => (string) ($user->address ?? ''),
                'introduction' => (string) ($user->introduction ?? ''),
                'departments' => $departments,
            ],
            'event_type' => $eventType,
            'changed_fields' => $changedFields,
        ];
    }

    /**
     * 向 appstore 发送已构建好的用户生命周期 Hook 纯数组载荷。
     *
     * @param string $hookName Hook 动作: user_onboard, user_offboard, user_update
     * @param array<string, mixed> $payload buildUserHookPayload() 生成的纯数组载荷
     * @param callable|null $sender 可选发送回调（默认走 Ihttp::ihttp_request）
     */
    public static function sendUserHookPayload(string $hookName, array $payload, ?callable $sender = null): void
    {
        $appKey = config('app.key') ?: '';
        if (empty($appKey)) {
            info('[appstore_hook] APP_KEY is empty, skip dispatchUserHook');
            return;
        }

        $url = sprintf('http://appstore/api/v1/internal/hooks/%s', $hookName);
        $headers = [
            'Content-Type' => 'application/json',
            'Authorization' => 'Bearer ' . md5($appKey),
            'Version' => Base::getVersion(),
        ];

        $body = json_encode($payload, JSON_UNESCAPED_UNICODE);
        $resp = $sender !== null
            ? $sender($url, $body, $headers, 5)
            : Ihttp::ihttp_request($url, $body, $headers, 5);
        if (Base::isError($resp)) {
            info('[appstore_hook] dispatch fail', [
                'url' => $url,
                'payload' => $payload,
                'error' => $resp,
            ]);
        }
    }

    /**
     * Dispatch user lifecycle hook to appstore (user_onboard/user_offboard/user_update).
     *
     * @param User $user 用户对象
     * @param string $action Hook 动作: user_onboard, user_offboard, user_update
     * @param string $eventType 事件类型: onboard, restore, offboarded, delete, profile_update, admin_update
     * @param array $changedFields 变更字段列表（仅 user_update 时有值）
     * @param callable|null $sender 可选发送回调（默认走 Ihttp::ihttp_request）
     */
    public static function dispatchUserHook(User $user, string $action, string $eventType = '', array $changedFields = [], ?callable $sender = null): void
    {
        $appKey = config('app.key') ?: '';
        if (empty($appKey)) {
            info('[appstore_hook] APP_KEY is empty, skip dispatchUserHook');
            return;
        }

        $payload = self::buildUserHookPayload($user, $eventType, $changedFields);
        self::sendUserHookPayload($action, $payload, $sender);
    }
}
