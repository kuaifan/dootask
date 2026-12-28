<?php

namespace App\Module;

/**
 * 安全的远程图片抓取与校验模块
 * - 严格仅允许 http:// 与 https:// 协议，阻断本地文件路径与 PHP stream wrapper（LFI）
 * - 阻断 SSRF 危险目标（环回、链路本地/云元数据、内部容器服务名、默认拒绝私网且支持 config 白名单）
 * - 解析 DNS 并通过 CURLOPT_RESOLVE 固定连接 IP，防止 DNS Rebinding；手动逐跳复检重定向
 * - 限制连接/请求超时与最大响应体，下载后先在内存校验真实图片 MIME 再交由调用方落盘
 */
class RemoteImageFetcher
{
    public const CONNECT_TIMEOUT = 5;
    public const REQUEST_TIMEOUT = 10;
    public const MAX_BYTES = 20 * 1024 * 1024; // 20MB
    public const MAX_PIXELS = 40_000_000; // 防解压炸弹（4000 万像素上限）
    public const MAX_REDIRECTS = 3;
    private const MAX_URL_LENGTH = 4096;

    /**
     * 允许的真实图片 MIME 与安全扩展名映射
     * @var array<string, string>
     */
    public const ALLOWED_MIME_EXT = [
        'image/png' => 'png',
        'image/jpeg' => 'jpg',
        'image/jpg' => 'jpg',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
    ];

    /**
     * 硬性禁止的内部主机名（包含环回、云元数据及 DooTask 内部容器服务名）
     * 即使配置了 remote_image_allow_hosts 也不得放行
     * @var string[]
     */
    private const HARD_BLOCKED_HOSTS = [
        'localhost',
        'localhost.localdomain',
        'ip6-localhost',
        'ip6-loopback',
        'host.docker.internal',
        'gateway.docker.internal',
        'metadata.google.internal',
        'metadata.goog',
        'nginx',
        'php',
        'appstore',
        'face',
        'redis',
        'mysql',
        'mariadb',
        'manticore',
        'elasticsearch',
        'search',
        'ai',
        'office',
        'onlyoffice',
        'drawio',
        'excalidraw',
        'mindmap',
        'file',
        'crontab',
        'db',
    ];

    /**
     * 硬性禁止的 IPv4 CIDR（环回、未指定、链路本地/云元数据、阿里云元数据、组播、保留段）
     * @var string[]
     */
    private const HARD_BLOCKED_IPV4_CIDRS = [
        '0.0.0.0/8',
        '127.0.0.0/8',
        '169.254.0.0/16',
        '100.100.100.200/32',
        '224.0.0.0/4',
        '240.0.0.0/4',
    ];

    /**
     * 硬性禁止的 IPv6 CIDR（未指定、环回、链路本地、AWS IPv6 IMDS、组播）
     * @var string[]
     */
    private const HARD_BLOCKED_IPV6_CIDRS = [
        '::/128',
        '::1/128',
        'fe80::/10',
        'fd00:ec2::254/128',
        'ff00::/8',
    ];

    /**
     * 默认禁止的私网 CIDR（仅在命中 config('dootask.remote_image_allow_hosts') 时可放行）
     * @var string[]
     */
    private const PRIVATE_IPV4_CIDRS = [
        '10.0.0.0/8',
        '172.16.0.0/12',
        '192.168.0.0/16',
        '100.64.0.0/10',
    ];

    /**
     * 默认禁止的 IPv6 私网 CIDR
     * @var string[]
     */
    private const PRIVATE_IPV6_CIDRS = [
        'fc00::/7',
    ];

    /**
     * 判断 MIME 是否为允许的图片类型
     */
    public static function isAllowedMime(string $mime): bool
    {
        return isset(self::ALLOWED_MIME_EXT[strtolower(trim($mime))]);
    }

    /**
     * 根据 MIME 获取安全文件扩展名
     */
    public static function extensionForMime(string $mime): ?string
    {
        return self::ALLOWED_MIME_EXT[strtolower(trim($mime))] ?? null;
    }

    /**
     * 在内存中校验二进制内容是否为真实允许的图片
     *
     * @return array{width: int, height: int, mime: string, extension: string}|null
     */
    public static function validateImageContent(string $content): ?array
    {
        if ($content === '' || strlen($content) > self::MAX_BYTES) {
            return null;
        }
        $info = @getimagesizefromstring($content);
        if (!is_array($info)) {
            return null;
        }
        $width = intval($info[0] ?? 0);
        $height = intval($info[1] ?? 0);
        $mime = strtolower((string) ($info['mime'] ?? ''));
        $ext = self::extensionForMime($mime);
        if ($width <= 0 || $height <= 0 || $ext === null) {
            return null;
        }
        if ($width > self::MAX_PIXELS || $height > self::MAX_PIXELS || ($width * $height) > self::MAX_PIXELS) {
            return null;
        }
        return [
            'width' => $width,
            'height' => $height,
            'mime' => $mime,
            'extension' => $ext,
        ];
    }

    /**
     * 解析并校验已落盘的本站本地图片路径，防止目录穿越读取 uploads/images 之外的任意文件
     *
     * @param string $src
     * @param bool $allowImagesDir 是否同时允许 public/images/ 目录
     * @return string|null 返回相对于 public/ 的安全路径
     */
    public static function resolveSafeLocalImagePath(string $src, bool $allowImagesDir = false): ?string
    {
        $src = trim($src);
        if ($src === '') {
            return null;
        }
        $relativePath = null;
        $allowedRoots = [];
        $uploadsRoot = realpath(public_path('uploads'));
        if ($uploadsRoot !== false) {
            $allowedRoots[] = $uploadsRoot;
        }
        if ($allowImagesDir) {
            $imagesRoot = realpath(public_path('images'));
            if ($imagesRoot !== false) {
                $allowedRoots[] = $imagesRoot;
            }
        }
        if (empty($allowedRoots)) {
            return null;
        }

        if (str_starts_with($src, '{{RemoteURL}}')) {
            $candidate = Base::leftDelete($src, '{{RemoteURL}}');
            $parsedPath = parse_url('/' . ltrim($candidate, '/'), PHP_URL_PATH);
            if (!is_string($parsedPath)) {
                return null;
            }
            $relativePath = Base::thumbRestore(ltrim($parsedPath, '/'));
        } else {
            $parsed = @parse_url($src);
            $path = is_array($parsed) ? (string) ($parsed['path'] ?? '') : '';
            if (str_starts_with($path, '/uploads/')) {
                $relativePath = Base::thumbRestore(ltrim($path, '/'));
            } elseif ($allowImagesDir && str_starts_with($path, '/images/')) {
                $relativePath = ltrim($path, '/');
            } elseif ($allowImagesDir && !str_contains($src, '://') && str_starts_with(ltrim($src, '/'), 'images/')) {
                $relativePath = ltrim($src, '/');
            }
        }

        if ($relativePath === null || $relativePath === '' || str_contains($relativePath, "\0")) {
            return null;
        }

        $realFile = realpath(public_path($relativePath));
        if ($realFile === false || !is_file($realFile)) {
            return null;
        }

        foreach ($allowedRoots as $root) {
            if (str_starts_with($realFile, $root . DIRECTORY_SEPARATOR)) {
                $publicRoot = realpath(public_path());
                if ($publicRoot !== false && str_starts_with($realFile, $publicRoot . DIRECTORY_SEPARATOR)) {
                    return str_replace(DIRECTORY_SEPARATOR, '/', substr($realFile, strlen($publicRoot) + 1));
                }
                return $relativePath;
            }
        }

        return null;
    }

    /**
     * 读取本地合法图片尺寸（仅允许白名单图片 MIME）
     *
     * @param string $relativePath
     * @return array{0: int, 1: int}|null
     */
    public static function getLocalImageDimensions(string $relativePath): ?array
    {
        $fullPath = public_path($relativePath);
        if (!is_file($fullPath)) {
            return null;
        }
        $info = @getimagesize($fullPath);
        if (!is_array($info)) {
            return null;
        }
        $width = intval($info[0] ?? 0);
        $height = intval($info[1] ?? 0);
        $mime = (string) ($info['mime'] ?? '');
        if ($width <= 0 || $height <= 0 || !self::isAllowedMime($mime)) {
            return null;
        }
        return [$width, $height];
    }

    /**
     * 查找已缓存的本地合法图片（兼容无后缀与带常见图片后缀）
     *
     * @param string $baseRelativePath 不含扩展名的相对路径
     * @param string|null $preferredExt 优先尝试的扩展名
     * @return array{path: string, width: int, height: int}|null
     */
    public static function findCachedLocalImage(string $baseRelativePath, ?string $preferredExt = null): ?array
    {
        $candidates = [];
        if ($preferredExt !== null && $preferredExt !== '') {
            $candidates[] = $baseRelativePath . '.' . ltrim(strtolower($preferredExt), '.');
        }
        foreach (['.png', '.jpg', '.jpeg', '.webp', '.gif', ''] as $suffix) {
            $candidate = $baseRelativePath . $suffix;
            if (!in_array($candidate, $candidates, true)) {
                $candidates[] = $candidate;
            }
        }
        foreach ($candidates as $candidate) {
            $dims = self::getLocalImageDimensions($candidate);
            if ($dims !== null) {
                return [
                    'path' => $candidate,
                    'width' => $dims[0],
                    'height' => $dims[1],
                ];
            }
        }
        return null;
    }

    /**
     * 校验 image_save_local === 'close' 时的图片 src（仅允许 http(s):// 或安全站内相对路径）
     */
    public static function isSafeExternalOrRelativeSrc(string $src): bool
    {
        $src = trim($src);
        if ($src === '' || strlen($src) > self::MAX_URL_LENGTH) {
            return false;
        }
        // 禁止控制字符、空白字符、反斜杠及可能逃逸 HTML 属性的字符
        if (preg_match('/[\x00-\x20\x7f"\'<>\\\\]|\s/u', $src)) {
            return false;
        }
        if (preg_match('/^https?:\/\//i', $src)) {
            $parsed = @parse_url($src);
            if (!is_array($parsed)) {
                return false;
            }
            $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
            $host = (string) ($parsed['host'] ?? '');
            if (!in_array($scheme, ['http', 'https'], true) || $host === '') {
                return false;
            }
            if (isset($parsed['user']) || isset($parsed['pass'])) {
                return false;
            }
            return true;
        }
        // 站内相对路径：以单 '/' 开头且非 '//'，禁止路径穿越 '..'
        if (str_starts_with($src, '/') && !str_starts_with($src, '//')) {
            if (str_contains($src, '..') || str_contains(rawurldecode($src), '..')) {
                return false;
            }
            $parsed = @parse_url($src);
            if (!is_array($parsed)) {
                return false;
            }
            if (isset($parsed['scheme']) || isset($parsed['host']) || isset($parsed['user']) || isset($parsed['pass']) || isset($parsed['port'])) {
                return false;
            }
            $path = (string) ($parsed['path'] ?? '');
            return str_starts_with($path, '/') && strlen($path) > 1;
        }
        return false;
    }

    /**
     * 校验远程图片目标 URL（协议、主机、DNS 解析结果与 IP 安全策略）
     *
     * @param string $url
     * @param callable|null $dnsResolver 可选自定义 DNS 解析回调（测试注入用）：fn(string $host): array<int, string>
     * @return array{url: string, scheme: string, raw_host: string, host: string, port: int, ip: string, ips: array<int, string>}|null
     */
    public static function validateTargetUrl(string $url, ?callable $dnsResolver = null): ?array
    {
        $url = trim($url);
        if ($url === '' || strlen($url) > self::MAX_URL_LENGTH) {
            return null;
        }
        if (preg_match('/[\x00-\x1f\x7f\\\\]|\s/u', $url)) {
            return null;
        }

        $parsed = @parse_url($url);
        if (!is_array($parsed)) {
            return null;
        }

        // 严格仅允许 http 与 https 协议
        $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
        if (!in_array($scheme, ['http', 'https'], true)) {
            return null;
        }

        // 拒绝 URL 凭据，防止 user@host 解析差异绕过
        if (isset($parsed['user']) || isset($parsed['pass'])) {
            return null;
        }

        $parsedHost = strtolower((string) ($parsed['host'] ?? ''));
        if ($parsedHost === '') {
            return null;
        }
        $isBracketedIpv6 = str_starts_with($parsedHost, '[') && str_ends_with($parsedHost, ']');
        $rawHost = $isBracketedIpv6 ? substr($parsedHost, 1, -1) : $parsedHost;
        if ($rawHost === '' || str_contains($rawHost, '%')) {
            return null;
        }
        $normalizedHost = rtrim($rawHost, '.');
        if ($normalizedHost === '') {
            return null;
        }

        $port = isset($parsed['port']) ? intval($parsed['port']) : ($scheme === 'https' ? 443 : 80);
        if ($port < 1 || $port > 65535) {
            return null;
        }

        // 拒绝非标准 IP 写法（八进制 0177.0.0.1、十进制 2130706433、十六进制 0x7f000001、简写 127.1、带尾点 IP）
        if (!$isBracketedIpv6 && WebhookUrlGuard::isNonStandardIpHost($rawHost, $normalizedHost)) {
            return null;
        }

        $isIpLiteral = filter_var($normalizedHost, FILTER_VALIDATE_IP) !== false;
        if ($isBracketedIpv6 && filter_var($normalizedHost, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
            return null;
        }
        if (!$isIpLiteral && !WebhookUrlGuard::isValidHostname($normalizedHost)) {
            return null;
        }

        // 硬性禁止环回、云元数据及内部容器服务名
        if (!$isIpLiteral && self::isHardBlockedHost($normalizedHost)) {
            return null;
        }

        $allowPrivate = self::isHostInAllowList($normalizedHost);
        $ips = $isIpLiteral
            ? [$normalizedHost]
            : ($dnsResolver !== null ? array_values(array_filter((array) $dnsResolver($normalizedHost), 'is_string')) : self::resolveHostIps($normalizedHost));

        if (empty($ips)) {
            return null;
        }

        $validIps = [];
        foreach ($ips as $ip) {
            $ip = trim($ip);
            if (filter_var($ip, FILTER_VALIDATE_IP) === false) {
                return null;
            }
            // 任何解析出的 IP 命中硬性危险段即整条拒绝
            if (self::isHardBlockedIp($ip)) {
                return null;
            }
            // 未在显式白名单内的主机拒绝所有私有/保留 IP 段
            if (!$allowPrivate && self::isPrivateOrReservedIp($ip)) {
                return null;
            }
            $validIps[] = $ip;
        }

        // 优先选择 IPv4，兼容无 IPv6 出口的容器环境
        $pinnedIp = $validIps[0];
        foreach ($validIps as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
                $pinnedIp = $ip;
                break;
            }
        }

        return [
            'url' => $url,
            'scheme' => $scheme,
            'raw_host' => $rawHost,
            'host' => $normalizedHost,
            'port' => $port,
            'ip' => $pinnedIp,
            'ips' => $validIps,
        ];
    }

    /**
     * 安全下载并校验远程图片（不落盘，仅在校验通过后返回二进制内容与图片元数据）
     *
     * @param string $url
     * @param callable|null $dnsResolver 测试注入 DNS 解析器
     * @param callable|null $httpClient 测试注入 HTTP 客户端：fn(array $target): array{status: int, headers: array<string, string>, body: string}|null
     * @return array{content: string, width: int, height: int, mime: string, extension: string}|null
     */
    public static function fetch(string $url, ?callable $dnsResolver = null, ?callable $httpClient = null): ?array
    {
        $currentUrl = trim($url);
        for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
            $target = self::validateTargetUrl($currentUrl, $dnsResolver);
            if ($target === null) {
                return null;
            }

            $response = $httpClient !== null ? $httpClient($target) : self::performCurlGet($target);
            if (!is_array($response)) {
                return null;
            }

            $status = intval($response['status'] ?? 0);
            $headers = is_array($response['headers'] ?? null) ? $response['headers'] : [];
            $body = (string) ($response['body'] ?? '');

            // 手动处理重定向，逐跳复检目标 URL、DNS 与 IP
            if (in_array($status, [301, 302, 303, 307, 308], true)) {
                if ($hop >= self::MAX_REDIRECTS) {
                    return null;
                }
                $location = self::extractHeader($headers, 'location');
                if ($location === null || $location === '') {
                    return null;
                }
                $nextUrl = self::resolveRedirectUrl($currentUrl, $location);
                if ($nextUrl === null) {
                    return null;
                }
                $currentUrl = $nextUrl;
                continue;
            }

            if ($status < 200 || $status >= 300) {
                return null;
            }

            $imageMeta = self::validateImageContent($body);
            if ($imageMeta === null) {
                return null;
            }

            return [
                'content' => $body,
                'width' => $imageMeta['width'],
                'height' => $imageMeta['height'],
                'mime' => $imageMeta['mime'],
                'extension' => $imageMeta['extension'],
            ];
        }

        return null;
    }

    /**
     * 判断主机名是否命中硬性禁止列表（环回、云元数据、内部容器服务名）
     */
    public static function isHardBlockedHost(string $host): bool
    {
        $host = strtolower(rtrim(trim($host, '[]'), '.'));
        if ($host === '') {
            return true;
        }
        if (in_array($host, self::HARD_BLOCKED_HOSTS, true)) {
            return true;
        }
        if (str_ends_with($host, '.localhost') || str_ends_with($host, '.internal')) {
            return true;
        }
        if (preg_match('/^dootask-[a-z0-9-]+$/i', $host)) {
            return true;
        }
        // 动态覆盖配置中的内部服务主机（禁止直接 env()，统一走 config()）
        foreach (self::configuredInternalHosts() as $internalHost) {
            if ($host === $internalHost) {
                return true;
            }
        }
        return false;
    }

    /**
     * 判断 IP 是否属于硬性禁止段（即使在白名单中也绝不放行）
     */
    public static function isHardBlockedIp(string $ip): bool
    {
        $rawBin = @inet_pton(trim($ip, '[] '));
        if ($rawBin === false) {
            return true;
        }

        $infraIpBins = function_exists('config') ? WebhookUrlGuard::configuredInfraHosts()['ip_bins'] : [];
        if (in_array($rawBin, $infraIpBins, true)) {
            return true;
        }

        if (strlen($rawBin) === 16) {
            foreach (self::HARD_BLOCKED_IPV6_CIDRS as $cidr) {
                if (WebhookUrlGuard::ipInCidr($rawBin, $cidr)) {
                    return true;
                }
            }
            $embeddedIpv4 = WebhookUrlGuard::extractEmbeddedIpv4Bin($rawBin);
            if ($embeddedIpv4 === null) {
                return false;
            }
            $rawBin = $embeddedIpv4;
            if (in_array($rawBin, $infraIpBins, true)) {
                return true;
            }
        }

        foreach (self::HARD_BLOCKED_IPV4_CIDRS as $cidr) {
            if (WebhookUrlGuard::ipInCidr($rawBin, $cidr)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 判断 IP 是否属于私网或非公网保留段
     */
    public static function isPrivateOrReservedIp(string $ip): bool
    {
        $packed = self::normalizePackedIp($ip);
        if ($packed === null) {
            return true;
        }
        $cidrs = strlen($packed) === 4 ? self::PRIVATE_IPV4_CIDRS : self::PRIVATE_IPV6_CIDRS;
        foreach ($cidrs as $cidr) {
            if (WebhookUrlGuard::ipInCidr($packed, $cidr)) {
                return true;
            }
        }
        $normalized = @inet_ntop($packed);
        if ($normalized === false) {
            return true;
        }
        return filter_var($normalized, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }

    /**
     * 判断主机是否命中 config('dootask.remote_image_allow_hosts') 白名单
     * 支持精确 host/IP、*.corp.local 通配子域名，或 *（仅放行私有网段，环回/云元数据/内部容器名始终硬性禁止）
     */
    public static function isHostInAllowList(string $host): bool
    {
        $host = strtolower(rtrim(trim($host, '[]'), '.'));
        if ($host === '') {
            return false;
        }
        $allowHosts = function_exists('config') ? config('dootask.remote_image_allow_hosts', []) : [];
        if (is_string($allowHosts)) {
            $allowHosts = explode(',', $allowHosts);
        }
        if (!is_array($allowHosts)) {
            return false;
        }
        $isIpLiteral = filter_var($host, FILTER_VALIDATE_IP) !== false;
        $hostBin = $isIpLiteral ? @inet_pton($host) : false;

        foreach ($allowHosts as $entry) {
            if (!is_string($entry)) {
                continue;
            }
            $rule = trim(strtolower($entry));
            if ($rule === '') {
                continue;
            }
            if ($rule === '*') {
                return true;
            }
            $rule = rtrim(trim($rule, '[] '), '.');
            if ($rule === '') {
                continue;
            }
            if ($rule === $host) {
                return true;
            }
            if ($hostBin !== false && filter_var($rule, FILTER_VALIDATE_IP) !== false) {
                $ruleBin = @inet_pton($rule);
                if ($ruleBin !== false && $ruleBin === $hostBin) {
                    return true;
                }
            }
            // 支持 *.corp.local 通配子域名
            if (!$isIpLiteral && str_starts_with($rule, '*.')) {
                $suffix = substr($rule, 1); // ".corp.local"
                if (strlen($suffix) > 1 && strlen($host) > strlen($suffix) && str_ends_with($host, $suffix)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * 构建远程图片抓取的 cURL 基础选项（固定 IP 防 DNS Rebinding、读取全局 TLS 开关与自定义 CA）
     *
     * @param array{url: string, scheme: string, raw_host?: string, host: string, port: int, ip: string, ips: array<int, string>} $target
     * @return array<int, mixed>
     */
    public static function buildCurlOptions(array $target): array
    {
        $sslVerify = function_exists('config')
            ? filter_var(config('dootask.http_ssl_verify', true), FILTER_VALIDATE_BOOLEAN)
            : true;

        $options = [
            CURLOPT_URL => $target['url'],
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_HEADER => false,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_MAXREDIRS => 0,
            CURLOPT_CONNECTTIMEOUT => self::CONNECT_TIMEOUT,
            CURLOPT_TIMEOUT => self::REQUEST_TIMEOUT,
            CURLOPT_MAXFILESIZE => self::MAX_BYTES,
            CURLOPT_SSL_VERIFYPEER => $sslVerify,
            CURLOPT_SSL_VERIFYHOST => $sslVerify ? 2 : 0,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; DooTask/1.0)',
            CURLOPT_HTTPHEADER => [
                'Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            ],
        ];

        $caBundle = function_exists('config') ? trim((string) config('dootask.http_ca_bundle', '')) : '';
        if ($caBundle !== '' && is_file($caBundle) && is_readable($caBundle)) {
            $options[CURLOPT_CAINFO] = $caBundle;
        }

        // 严格限定仅允许 HTTP/HTTPS 协议
        if (defined('CURLOPT_PROTOCOLS_STR')) {
            $options[CURLOPT_PROTOCOLS_STR] = 'http,https';
        } elseif (defined('CURLOPT_PROTOCOLS')) {
            $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
        }

        // 域名请求使用 CURLOPT_RESOLVE 固定已校验的 IP，防止 DNS Rebinding（含带尾点域名同时钉住原值与去尾点值）
        $normalizedHost = (string) ($target['host'] ?? '');
        $rawHost = (string) ($target['raw_host'] ?? $normalizedHost);
        if ($normalizedHost !== '' && filter_var($normalizedHost, FILTER_VALIDATE_IP) === false) {
            $pinIp = str_contains($target['ip'], ':') ? "[{$target['ip']}]" : $target['ip'];
            $resolve = ["{$rawHost}:{$target['port']}:{$pinIp}"];
            if ($rawHost !== $normalizedHost) {
                $resolve[] = "{$normalizedHost}:{$target['port']}:{$pinIp}";
            }
            $options[CURLOPT_RESOLVE] = $resolve;
        }

        return $options;
    }

    /**
     * 通过 cURL 执行受限 GET 请求（固定 IP、超时控制、流式字节上限、禁用自动重定向）
     *
     * @param array{url: string, scheme: string, raw_host?: string, host: string, port: int, ip: string, ips: array<int, string>} $target
     * @return array{status: int, headers: array<string, string>, body: string}|null
     */
    private static function performCurlGet(array $target): ?array
    {
        $ch = curl_init();
        if ($ch === false) {
            return null;
        }

        $body = '';
        $headers = [];
        $exceeded = false;

        $options = self::buildCurlOptions($target);
        $options[CURLOPT_HEADERFUNCTION] = static function ($ch, string $headerLine) use (&$headers): int {
            $len = strlen($headerLine);
            $parts = explode(':', $headerLine, 2);
            if (count($parts) === 2) {
                $name = strtolower(trim($parts[0]));
                $headers[$name] = trim($parts[1]);
            }
            return $len;
        };
        $options[CURLOPT_WRITEFUNCTION] = static function ($ch, string $chunk) use (&$body, &$exceeded): int {
            $chunkLen = strlen($chunk);
            if (strlen($body) + $chunkLen > self::MAX_BYTES) {
                $exceeded = true;
                return 0; // 中止传输
            }
            $body .= $chunk;
            return $chunkLen;
        };

        curl_setopt_array($ch, $options);
        $ok = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);

        if ($ok === false || $exceeded) {
            return null;
        }

        return [
            'status' => $status,
            'headers' => $headers,
            'body' => $body,
        ];
    }

    /**
     * 解析主机名对应的 IPv4/IPv6 地址
     *
     * @return array<int, string>
     */
    private static function resolveHostIps(string $host): array
    {
        $ips = [];
        $records = @dns_get_record($host, DNS_A | DNS_AAAA);
        if (is_array($records)) {
            foreach ($records as $record) {
                if (!empty($record['ip']) && filter_var($record['ip'], FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $ips[] = $record['ip'];
                } elseif (!empty($record['ipv6']) && filter_var($record['ipv6'], FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
                    $ips[] = $record['ipv6'];
                }
            }
        }
        $v4List = @gethostbynamel($host);
        if (is_array($v4List)) {
            foreach ($v4List as $ip) {
                if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $ips[] = $ip;
                }
            }
        }
        return array_values(array_unique($ips));
    }

    /**
     * 读取配置中的内部服务主机名（统一通过 config()，不直接调用 env()）
     *
     * @return string[]
     */
    private static function configuredInternalHosts(): array
    {
        if (!function_exists('config')) {
            return [];
        }
        $candidates = array_merge(
            [
                config('dootask.search_host'),
                config('dootask.ai_host'),
            ],
            WebhookUrlGuard::configuredInfraHosts()['hosts']
        );
        $hosts = [];
        foreach ($candidates as $item) {
            if (is_string($item)) {
                $normalized = strtolower(rtrim(trim($item, '[] '), '.'));
                if ($normalized !== '') {
                    $hosts[] = $normalized;
                }
            }
        }
        return array_values(array_unique($hosts));
    }

    /**
     * 将 IP 字符串规整为二进制字节（自动解包 IPv4-mapped / IPv4-translated / NAT64 / IPv4-compatible / 6to4 IPv6）
     */
    private static function normalizePackedIp(string $ip): ?string
    {
        $packed = @inet_pton(trim($ip, '[] '));
        if ($packed === false) {
            return null;
        }
        if (strlen($packed) === 16) {
            $embeddedIpv4 = WebhookUrlGuard::extractEmbeddedIpv4Bin($packed);
            if ($embeddedIpv4 !== null) {
                return $embeddedIpv4;
            }
        }
        return $packed;
    }

    /**
     * 解析重定向 Location 为绝对 URL
     */
    private static function resolveRedirectUrl(string $baseUrl, string $location): ?string
    {
        $location = trim($location);
        if ($location === '' || preg_match('/[\x00-\x1f\x7f\\\\]/', $location)) {
            return null;
        }
        if (preg_match('/^https?:\/\//i', $location)) {
            return $location;
        }
        $base = @parse_url($baseUrl);
        if (!is_array($base) || empty($base['scheme']) || empty($base['host'])) {
            return null;
        }
        $scheme = strtolower((string) $base['scheme']);
        $host = (string) $base['host'];
        $port = isset($base['port']) ? ':' . intval($base['port']) : '';

        if (str_starts_with($location, '//')) {
            return $scheme . ':' . $location;
        }
        if (str_starts_with($location, '/')) {
            return "{$scheme}://{$host}{$port}{$location}";
        }
        $basePath = (string) ($base['path'] ?? '/');
        $dir = substr($basePath, 0, (int) strrpos($basePath, '/') + 1);
        return "{$scheme}://{$host}{$port}{$dir}{$location}";
    }

    /**
     * 大小写不敏感提取响应头
     *
     * @param array<string, string> $headers
     */
    private static function extractHeader(array $headers, string $name): ?string
    {
        $lower = strtolower($name);
        foreach ($headers as $k => $v) {
            if (strtolower((string) $k) === $lower) {
                return is_string($v) ? trim($v) : null;
            }
        }
        return null;
    }
}
