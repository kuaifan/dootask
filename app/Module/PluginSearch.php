<?php

namespace App\Module;

use App\Models\User;

/**
 * 跨应用联邦搜索（HTTP Provider，协议见 docs/microapp-window/contract.md 第 1.5 节）
 * - 扫描已安装应用包配置（Apps::packageConfig）中的 search 声明，按 visible_to 过滤
 * - 代理查询时按当前登录用户签发应用令牌（AppToken::issue），经内网 Nginx 转发至 apps/... 端点，严格 2 秒超时
 * - 仅允许 apps/ 开头的安全相对路径，杜绝 SSRF
 */
class PluginSearch
{
    private const ALLOWED_TONES = ['success', 'danger', 'warning', 'info', 'muted'];
    private const MAX_TAGS = 3;
    private const TIMEOUT_SECONDS = 2;

    /**
     * 获取当前用户可见的已安装插件搜索源清单（按 order 升序）
     *
     * @param User $user
     * @param string $lang
     * @return array<int, array<string, mixed>>
     */
    public static function providersForUser(User $user, string $lang = 'zh'): array
    {
        $list = [];
        foreach (Apps::installedIds() as $appId) {
            foreach (self::extractAppProviders($appId, $user, $lang) as $item) {
                unset($item['endpoint']);
                $list[] = $item;
            }
        }
        usort($list, static function (array $a, array $b): int {
            return ($a['order'] <=> $b['order'])
                ?: strcmp((string)$a['app_id'], (string)$b['app_id'])
                ?: strcmp((string)$a['key'], (string)$b['key']);
        });
        return $list;
    }

    /**
     * 代理查询单个插件搜索源，超时或异常时静默降级为空结果
     *
     * @param User $user
     * @param string $appId
     * @param string $providerKey
     * @param string $term
     * @param int $limit
     * @param string $cursor
     * @param string $lang
     * @return array{entries: array<int, array<string, mixed>>, isPaginated: bool, cursor: string|int|null}
     */
    public static function search(
        User $user,
        string $appId,
        string $providerKey,
        string $term,
        int $limit = 10,
        string $cursor = '',
        string $lang = 'zh',
    ): array {
        $empty = ['entries' => [], 'isPaginated' => false, 'cursor' => null];
        $appId = trim($appId);
        $providerKey = trim($providerKey) ?: 'default';
        $term = trim($term);
        if ($appId === '' || !Apps::isValidAppId($appId) || $term === '') {
            return $empty;
        }

        $provider = self::findProviderForUser($user, $appId, $providerKey, $lang);
        if ($provider === null) {
            return $empty;
        }

        try {
            $issued = AppToken::issue((int)$user->userid, $appId);
            $token = trim((string)($issued['token'] ?? ''));
        } catch (\Throwable $e) {
            info('[plugin_search] issue app token fail', ['appid' => $appId, 'error' => $e->getMessage()]);
            return $empty;
        }
        if ($token === '') {
            return $empty;
        }

        $limit = max(1, min(50, $limit));
        $query = [
            'term' => $term,
            'limit' => $limit,
        ];
        if ($cursor !== '') {
            $query['cursor'] = $cursor;
        }

        $baseUrl = rtrim((string)config('dootask.internal_nginx_url', 'http://nginx'), '/');
        $url = $baseUrl . '/' . $provider['endpoint'] . '?' . http_build_query($query);
        $headers = [
            'Authorization' => 'Bearer ' . $token,
            'Accept' => 'application/json',
            'Accept-Language' => $lang ?: 'zh',
        ];

        $resp = Ihttp::ihttp_request($url, [], $headers, self::TIMEOUT_SECONDS);
        if (Base::isError($resp) || (int)($resp['msg'] ?? 0) !== 200) {
            return $empty;
        }

        $decoded = json_decode((string)($resp['data'] ?? ''), true);
        if (!is_array($decoded)) {
            return $empty;
        }

        return self::normalizeResponse($decoded, $provider['menu_key'], $limit);
    }

    /**
     * 解析并校验单个插件在 config.yml 中声明的 search 列表
     *
     * @param string $appId
     * @param User $user
     * @param string $lang
     * @return array<int, array<string, mixed>>
     */
    private static function extractAppProviders(string $appId, User $user, string $lang): array
    {
        $pkg = Apps::packageConfig($appId);
        if (!is_array($pkg) || empty($pkg['search']) || !is_array($pkg['search'])) {
            return [];
        }

        // 支持单对象（search: { endpoint: ... }）或数组（search: [ ... ]）
        $rawList = array_is_list($pkg['search']) ? $pkg['search'] : [$pkg['search']];
        $menus = is_array($pkg['menu_items'] ?? null) ? $pkg['menu_items'] : [];
        $firstMenu = (is_array($menus[0] ?? null)) ? $menus[0] : [];
        $defaultMenuKey = trim((string)($firstMenu['key'] ?? ''));
        $defaultName = self::localize($firstMenu['label'] ?? null, $lang)
            ?: self::localize($pkg['name'] ?? null, $lang)
            ?: $appId;
        $defaultIcon = self::resolveIcon($appId, $firstMenu['icon'] ?? null);

        $seen = [];
        $providers = [];
        foreach ($rawList as $item) {
            if (!is_array($item)) {
                continue;
            }
            $endpoint = self::sanitizeEndpoint((string)($item['endpoint'] ?? ''));
            if ($endpoint === '') {
                continue;
            }
            if (!self::isVisibleToUser($item, $user)) {
                continue;
            }
            $key = trim((string)($item['key'] ?? 'default'));
            if ($key === '' || !preg_match('/^[A-Za-z0-9_-]{1,64}$/', $key) || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;

            $name = self::localize($item['name'] ?? null, $lang) ?: $defaultName;
            $menuKey = trim((string)($item['menu_key'] ?? '')) ?: $defaultMenuKey;
            $icon = array_key_exists('icon', $item)
                ? self::resolveIcon($appId, $item['icon'])
                : $defaultIcon;
            $order = is_numeric($item['order'] ?? null) ? (int)$item['order'] : 100;

            $providers[] = [
                'id' => "plugin:{$appId}:{$key}",
                'app_id' => $appId,
                'key' => $key,
                'name' => $name,
                'icon' => $icon,
                'menu_key' => $menuKey,
                'order' => $order,
                'in_app_search' => ($item['in_app_search'] ?? false) === true,
                'endpoint' => $endpoint,
            ];
        }

        return $providers;
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function findProviderForUser(User $user, string $appId, string $providerKey, string $lang): ?array
    {
        if (!Apps::isInstalled($appId)) {
            return null;
        }
        foreach (self::extractAppProviders($appId, $user, $lang) as $provider) {
            if ($provider['key'] === $providerKey) {
                return $provider;
            }
        }
        return null;
    }

    /**
     * 仅放行 apps/ 开头的安全相对路径（无协议、无 ..、无查询串），杜绝 SSRF
     */
    public static function sanitizeEndpoint(string $raw): string
    {
        $path = ltrim(trim($raw), '/');
        if ($path === '' || str_contains($path, '..') || str_contains($path, '?') || str_contains($path, '#')) {
            return '';
        }
        if (!preg_match('#^apps/[A-Za-z0-9._/-]+$#', $path)) {
            return '';
        }
        return $path;
    }

    /**
     * 同 contract 1.2 节 visible_to 规则：未写=所有人，空值=无人可见，支持 all / admin / 用户ID列表
     *
     * @param array<string, mixed> $item
     */
    private static function isVisibleToUser(array $item, User $user): bool
    {
        if (!array_key_exists('visible_to', $item) || $item['visible_to'] === null) {
            return true;
        }
        $raw = $item['visible_to'];
        $tokens = is_array($raw)
            ? array_map(static fn ($v) => trim((string)$v), $raw)
            : array_map('trim', explode(',', (string)$raw));
        $tokens = array_values(array_filter($tokens, static fn (string $v): bool => $v !== ''));
        if (empty($tokens)) {
            return false;
        }
        $isAdmin = (bool)$user->isAdmin();
        $userId = (int)$user->userid;
        foreach ($tokens as $token) {
            if ($token === 'all') {
                return true;
            }
            if ($token === 'admin' && $isAdmin) {
                return true;
            }
            if (ctype_digit($token) && (int)$token === $userId) {
                return true;
            }
        }
        return false;
    }

    /**
     * 按请求语言提取多语言标题
     *
     * @param mixed $value
     */
    private static function localize($value, string $lang): string
    {
        if (is_string($value)) {
            return trim($value);
        }
        if (!is_array($value)) {
            return '';
        }
        $langLower = strtolower(trim($lang));
        $candidates = [];
        if ($langLower !== '') {
            $candidates[] = $lang;
            $candidates[] = $langLower;
            if (str_contains($langLower, '-')) {
                $candidates[] = explode('-', $langLower, 2)[0];
            }
        }
        $candidates[] = 'zh';
        $candidates[] = 'en';
        foreach ($candidates as $key) {
            if (is_string($value[$key] ?? null) && trim($value[$key]) !== '') {
                return trim($value[$key]);
            }
        }
        foreach ($value as $item) {
            if (is_string($item) && trim($item) !== '') {
                return trim($item);
            }
        }
        return '';
    }

    /**
     * @param mixed $rawIcon
     */
    private static function resolveIcon(string $appId, $rawIcon): string
    {
        $icon = is_string($rawIcon) ? trim($rawIcon) : '';
        if ($icon === '') {
            return "appstore/api/v1/asset/{$appId}/logo.svg";
        }
        if (preg_match('#^(https?:)?//#i', $icon)) {
            return $icon;
        }
        $clean = ltrim(preg_replace('#^\./#', '', $icon) ?? $icon, '/');
        if ($clean === '' || str_contains($clean, '..')) {
            return "appstore/api/v1/asset/{$appId}/logo.svg";
        }
        if (str_starts_with($clean, 'apps/') || str_starts_with($clean, 'appstore/')) {
            return $clean;
        }
        return "appstore/api/v1/asset/{$appId}/{$clean}";
    }

    /**
     * 归一化并清洗插件返回的搜索结果
     *
     * @param array<string, mixed> $decoded
     * @return array{entries: array<int, array<string, mixed>>, isPaginated: bool, cursor: string|int|null}
     */
    public static function normalizeResponse(array $decoded, string $defaultMenuKey, int $limit): array
    {
        $rawEntries = is_array($decoded['entries'] ?? null) ? $decoded['entries'] : [];
        $entries = [];

        foreach ($rawEntries as $row) {
            if (!is_array($row)) {
                continue;
            }
            $id = trim((string)($row['id'] ?? ''));
            $title = trim((string)($row['title'] ?? ''));
            if ($id === '' || $title === '') {
                continue;
            }

            $tags = [];
            if (is_array($row['tags'] ?? null)) {
                foreach ($row['tags'] as $tag) {
                    if (count($tags) >= self::MAX_TAGS || !is_array($tag)) {
                        continue;
                    }
                    $tagName = trim((string)($tag['name'] ?? ''));
                    if ($tagName === '') {
                        continue;
                    }
                    $tone = trim((string)($tag['tone'] ?? 'muted'));
                    if (!in_array($tone, self::ALLOWED_TONES, true)) {
                        $tone = 'muted';
                    }
                    $tags[] = ['name' => $tagName, 'tone' => $tone];
                }
            }

            $open = is_array($row['open'] ?? null) ? $row['open'] : [];
            $openKey = trim((string)($open['key'] ?? '')) ?: $defaultMenuKey;
            $openQuery = [];
            if (is_array($open['query'] ?? null)) {
                foreach ($open['query'] as $qKey => $qVal) {
                    if (is_string($qKey) && $qKey !== '' && (is_string($qVal) || is_int($qVal) || is_float($qVal) || is_bool($qVal))) {
                        $openQuery[$qKey] = $qVal;
                    }
                }
            }

            $entries[] = [
                'id' => $id,
                'title' => $title,
                'desc' => trim((string)($row['desc'] ?? '')),
                'activity' => trim((string)($row['activity'] ?? '')),
                'icon' => trim((string)($row['icon'] ?? '')),
                'tags' => $tags,
                'open' => [
                    'key' => $openKey,
                    'query' => $openQuery,
                ],
            ];

            if (count($entries) >= $limit) {
                break;
            }
        }

        // 游标分页兜底：空页一律判定无更多页，避免死循环翻页
        $hasEntries = count($entries) > 0;
        $rawPaginated = ($decoded['isPaginated'] ?? false) === true;
        $rawCursor = $decoded['cursor'] ?? null;
        $validCursor = (is_string($rawCursor) && trim($rawCursor) !== '') || is_int($rawCursor);
        $cursor = ($hasEntries && $rawPaginated && $validCursor) ? $rawCursor : null;

        return [
            'entries' => $entries,
            'isPaginated' => $cursor !== null,
            'cursor' => $cursor,
        ];
    }
}
