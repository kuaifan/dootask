<?php

namespace App\Module;

/**
 * Bot Webhook 目标 URL 安全校验与 DNS 解析固定（防 SSRF / DNS Rebinding）
 */
class WebhookUrlGuard
{
    /**
     * 硬性禁止的内部主机名（任何白名单均不豁免）
     */
    private const BLOCKED_HOSTNAMES = [
        'localhost',
        'nginx',
        'php',
        'appstore',
        'face',
        'redis',
        'mysql',
        'mariadb',
        'manticore',
        'elasticsearch',
    ];

    /**
     * 硬性禁止的 IPv4 网段（任何白名单均不豁免）
     */
    private const HARD_BLOCKED_IPV4_CIDRS = [
        '127.0.0.0/8',        // 环回
        '0.0.0.0/8',          // 未指定
        '169.254.0.0/16',     // 链路本地 / AWS/GCP/Azure 云元数据
        '100.100.100.200/32', // 阿里云元数据
        '224.0.0.0/4',        // 组播
        '240.0.0.0/4',        // 保留 / 广播
    ];

    /**
     * 默认拒绝的私有/共享 IPv4 网段（命中 bot_webhook_allow_hosts 白名单时允许）
     */
    private const PRIVATE_IPV4_CIDRS = [
        '10.0.0.0/8',         // RFC1918
        '172.16.0.0/12',      // RFC1918
        '192.168.0.0/16',     // RFC1918
        '100.64.0.0/10',      // CGNAT (RFC6598)
    ];

    /**
     * 硬性禁止的 IPv6 网段（任何白名单均不豁免）
     */
    private const HARD_BLOCKED_IPV6_CIDRS = [
        '::1/128',            // 环回
        '::/128',             // 未指定
        'fe80::/10',          // 链路本地
        'fd00:ec2::254/128',  // AWS EC2 IPv6 云元数据
        'ff00::/8',           // 组播
    ];

    /**
     * 默认拒绝的私有 IPv6 网段（命中 bot_webhook_allow_hosts 白名单时允许）
     */
    private const PRIVATE_IPV6_CIDRS = [
        'fc00::/7',           // 唯一本地地址 (ULA)
    ];

    /**
     * 校验并解析 Bot Webhook 目标 URL
     *
     * @param string $url 目标 URL
     * @param callable|null $dnsResolver 可选 DNS 解析器 fn(string $host): array<int, string>
     * @param array|string|null $allowHosts 可选白名单覆写（默认读取 config('dootask.bot_webhook_allow_hosts')）
     * @return array{ret: int, msg: string, data: array}
     */
    public static function validate(string $url, ?callable $dnsResolver = null, array|string|null $allowHosts = null): array
    {
        if ($url === '') {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }

        // 拒绝任何控制字符（含 \r \n \0 \t 等）
        if (preg_match('/[\x00-\x1F\x7F]/', $url) === 1) {
            return Base::retError('URL格式不正确', ['reason' => 'control_characters']);
        }

        // 仅允许 http:// 与 https://，并前置检查 authority 防止解析器差异（凭据/反斜杠/空白）
        if (!preg_match('/^(https?):\/\/([^\/?#]*)/i', $url, $matches)) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_scheme']);
        }
        $authority = $matches[2];
        if ($authority === '') {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }
        if (str_contains($authority, '@')) {
            return Base::retError('URL格式不正确', ['reason' => 'credentials_not_allowed']);
        }
        if (str_contains($authority, '\\') || preg_match('/\s/', $authority) === 1) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }

        $parts = @parse_url($url);
        if (!is_array($parts) || !isset($parts['scheme']) || $parts['scheme'] === '' || !isset($parts['host']) || $parts['host'] === '') {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }
        if (isset($parts['user']) || isset($parts['pass'])) {
            return Base::retError('URL格式不正确', ['reason' => 'credentials_not_allowed']);
        }

        $scheme = strtolower((string) $parts['scheme']);
        if (!in_array($scheme, ['http', 'https'], true)) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_scheme']);
        }

        $port = isset($parts['port']) ? (int) $parts['port'] : ($scheme === 'https' ? 443 : 80);
        if ($port < 1 || $port > 65535) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_port']);
        }

        $rawHost = strtolower((string) $parts['host']);
        $isBracketedIpv6 = str_starts_with($rawHost, '[') && str_ends_with($rawHost, ']');
        $unwrappedHost = $isBracketedIpv6 ? substr($rawHost, 1, -1) : $rawHost;

        if ($unwrappedHost === '' || str_contains($unwrappedHost, '%')) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }

        $normalizedHost = rtrim($unwrappedHost, '.');
        if ($normalizedHost === '') {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }

        // 拒绝非标准 IP 写法（八进制/十六进制/整数/简写 IPv4，以及带尾点的 IP 字面量）
        if (!$isBracketedIpv6 && self::isNonStandardIpHost($unwrappedHost, $normalizedHost)) {
            return Base::retError('URL格式不正确', ['reason' => 'non_standard_ip']);
        }

        $isIpLiteral = filter_var($normalizedHost, FILTER_VALIDATE_IP) !== false;
        if ($isBracketedIpv6 && filter_var($normalizedHost, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }
        if (!$isIpLiteral && !self::isValidHostname($normalizedHost)) {
            return Base::retError('URL格式不正确', ['reason' => 'invalid_url']);
        }

        // 收集当前 config() 中配置的 DB/Redis 主机名和 IP（请求级动态读取，不在静态属性中缓存）
        $configuredInfra = self::configuredInfraHosts();

        // 1. 硬性禁止的主机名（任何白名单均不豁免）
        if (!$isIpLiteral && self::isHardBlockedHostname($normalizedHost, $configuredInfra['hosts'])) {
            return Base::retError('URL格式不正确', ['reason' => 'blocked_host']);
        }

        // 2. 解析 IP（IP 字面量直接使用；域名解析全部 A/AAAA 记录）
        if ($isIpLiteral) {
            $resolvedIps = [$normalizedHost];
        } else {
            $resolver = $dnsResolver ?? [self::class, 'defaultDnsResolver'];
            $rawIps = $resolver($normalizedHost);
            if (!is_array($rawIps) || empty($rawIps)) {
                return Base::retError('URL格式不正确', ['reason' => 'dns_resolve_failed']);
            }
            $resolvedIps = [];
            foreach ($rawIps as $candidate) {
                if (!is_string($candidate) || filter_var($candidate, FILTER_VALIDATE_IP) === false) {
                    return Base::retError('URL格式不正确', ['reason' => 'dns_resolve_failed']);
                }
                $resolvedIps[] = $candidate;
            }
            $resolvedIps = array_values(array_unique($resolvedIps));
        }

        // 3. 逐一校验所有解析出的 IP：硬性拦截优先于白名单；私有网段仅命中主机白名单或解析 IP/CIDR 白名单时放行
        $allowRules = self::parseAllowHosts($allowHosts);
        $hostAllowedForPrivate = self::matchesAllowHosts($normalizedHost, $isIpLiteral, $allowRules);

        foreach ($resolvedIps as $ip) {
            $classification = self::classifyIp($ip, $configuredInfra['ip_bins']);
            if ($classification === 'hard_blocked') {
                return Base::retError('URL格式不正确', ['reason' => 'blocked_ip']);
            }
            if ($classification === 'private' && !$hostAllowedForPrivate && !self::ipMatchesAllowRules($ip, $allowRules)) {
                return Base::retError('目标地址属于内网网段，如需放行请联系管理员配置 BOT_WEBHOOK_ALLOW_HOSTS', ['reason' => 'private_ip_not_allowed']);
            }
        }

        // 4. 构造 CURLOPT_RESOLVE 固定 IP 列表（防止 DNS Rebinding）
        $curlResolve = [];
        if (!$isIpLiteral) {
            $formattedIps = array_map(
                static fn(string $ip): string => str_contains($ip, ':') ? "[{$ip}]" : $ip,
                $resolvedIps
            );
            $ipList = implode(',', $formattedIps);
            $curlResolve[] = "{$unwrappedHost}:{$port}:{$ipList}";
            if ($unwrappedHost !== $normalizedHost) {
                $curlResolve[] = "{$normalizedHost}:{$port}:{$ipList}";
            }
        }

        return Base::retSuccess('success', [
            'url' => $url,
            'scheme' => $scheme,
            'host' => $normalizedHost,
            'port' => $port,
            'ips' => $resolvedIps,
            'resolve' => $curlResolve,
        ]);
    }

    /**
     * 判断是否为非标准 IPv4 写法（八进制/十六进制/整数/简写 IPv4 或带尾点 IP）
     */
    public static function isNonStandardIpHost(string $unwrappedHost, string $normalizedHost): bool
    {
        if (str_contains($normalizedHost, ':')) {
            return false;
        }

        $parts = explode('.', $normalizedHost);
        if (count($parts) < 1 || count($parts) > 4) {
            return false;
        }

        foreach ($parts as $part) {
            if ($part === '' || preg_match('/^(?:0x[0-9a-f]+|[0-9]+)$/i', $part) !== 1) {
                return false;
            }
        }

        // 全部为数字/十六进制段时，仅标准 4 段十进制且无前导零且不带尾点的合法 IPv4 才放行
        if ($unwrappedHost !== $normalizedHost || count($parts) !== 4) {
            return true;
        }
        foreach ($parts as $part) {
            if (preg_match('/^(?:0|[1-9][0-9]*)$/', $part) !== 1) {
                return true;
            }
        }

        return filter_var($normalizedHost, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) === false;
    }

    /**
     * 校验域名格式是否符合主机名规范
     */
    public static function isValidHostname(string $host): bool
    {
        if (strlen($host) > 253) {
            return false;
        }
        $labels = explode('.', $host);
        foreach ($labels as $label) {
            if ($label === '' || strlen($label) > 63) {
                return false;
            }
            if (preg_match('/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/', $label) !== 1) {
                return false;
            }
        }
        return true;
    }

    /**
     * 判断是否为硬性禁止的内部主机名
     *
     * @param string $host
     * @param string[] $configuredHosts
     */
    private static function isHardBlockedHostname(string $host, array $configuredHosts): bool
    {
        if (in_array($host, self::BLOCKED_HOSTNAMES, true)) {
            return true;
        }
        if (str_ends_with($host, '.localhost')) {
            return true;
        }
        if (str_starts_with($host, 'dootask-')) {
            if (!str_contains($host, '.')) {
                return true;
            }
            foreach (['.local', '.internal', '.docker.internal', '.svc.cluster.local'] as $internalSuffix) {
                if (str_ends_with($host, $internalSuffix)) {
                    return true;
                }
            }
        }
        if (in_array($host, $configuredHosts, true)) {
            return true;
        }
        return false;
    }

    /**
     * 读取 config() 中配置的数据库与 Redis 主机名/IP（动态读取以适配运行时配置）
     *
     * @return array{hosts: string[], ip_bins: string[]}
     */
    public static function configuredInfraHosts(): array
    {
        $candidates = [];

        $connections = config('database.connections', []);
        if (is_array($connections)) {
            foreach ($connections as $conn) {
                if (!is_array($conn)) {
                    continue;
                }
                self::collectHostCandidates($candidates, $conn['host'] ?? null);
                if (isset($conn['read']) && is_array($conn['read'])) {
                    self::collectHostCandidates($candidates, $conn['read']['host'] ?? null);
                }
                if (isset($conn['write']) && is_array($conn['write'])) {
                    self::collectHostCandidates($candidates, $conn['write']['host'] ?? null);
                }
                if (!empty($conn['url']) && is_string($conn['url'])) {
                    $parsedHost = parse_url($conn['url'], PHP_URL_HOST);
                    if (is_string($parsedHost)) {
                        self::collectHostCandidates($candidates, $parsedHost);
                    }
                }
            }
        }

        $redis = config('database.redis', []);
        if (is_array($redis)) {
            foreach ($redis as $conn) {
                if (!is_array($conn)) {
                    continue;
                }
                self::collectHostCandidates($candidates, $conn['host'] ?? null);
                if (!empty($conn['url']) && is_string($conn['url'])) {
                    $parsedHost = parse_url($conn['url'], PHP_URL_HOST);
                    if (is_string($parsedHost)) {
                        self::collectHostCandidates($candidates, $parsedHost);
                    }
                }
            }
        }

        $hosts = [];
        $ipBins = [];
        foreach ($candidates as $raw) {
            $normalized = rtrim(trim(strtolower($raw), " \t\n\r\0\x0B[]"), '.');
            if ($normalized === '') {
                continue;
            }
            if (filter_var($normalized, FILTER_VALIDATE_IP) !== false) {
                $bin = @inet_pton($normalized);
                if ($bin !== false) {
                    $ipBins[] = $bin;
                }
            } else {
                $hosts[] = $normalized;
            }
        }

        return [
            'hosts' => array_values(array_unique($hosts)),
            'ip_bins' => array_values(array_unique($ipBins)),
        ];
    }

    /**
     * @param string[] $candidates
     * @param mixed $value
     */
    private static function collectHostCandidates(array &$candidates, mixed $value): void
    {
        if (is_string($value) && trim($value) !== '') {
            $candidates[] = trim($value);
        } elseif (is_array($value)) {
            foreach ($value as $item) {
                if (is_string($item) && trim($item) !== '') {
                    $candidates[] = trim($item);
                }
            }
        }
    }

    /**
     * 解析白名单配置（逗号分隔字符串或数组）
     *
     * @param array|string|null $allowHosts
     * @return string[]
     */
    public static function parseAllowHosts(array|string|null $allowHosts): array
    {
        if ($allowHosts === null) {
            $allowHosts = config('dootask.bot_webhook_allow_hosts', '');
        }
        $items = is_array($allowHosts) ? $allowHosts : explode(',', (string) $allowHosts);
        $rules = [];
        foreach ($items as $item) {
            if (!is_string($item)) {
                continue;
            }
            $rule = trim(strtolower($item));
            if ($rule === '') {
                continue;
            }
            if ($rule !== '*') {
                $rule = rtrim(trim($rule, '[]'), '.');
            }
            if ($rule !== '') {
                $rules[] = $rule;
            }
        }
        return array_values(array_unique($rules));
    }

    /**
     * 检查目标主机是否命中内网白名单规则（支持精确 host/IP、IPv4/IPv6 CIDR、*.corp.local 通配子域名及 *）
     *
     * @param string $normalizedHost
     * @param bool $isIpLiteral
     * @param string[] $rules
     */
    public static function matchesAllowHosts(string $normalizedHost, bool $isIpLiteral, array $rules): bool
    {
        if (empty($rules)) {
            return false;
        }
        if ($isIpLiteral) {
            return self::ipMatchesAllowRules($normalizedHost, $rules);
        }

        foreach ($rules as $rule) {
            if ($rule === '*') {
                return true;
            }
            if (str_starts_with($rule, '*.')) {
                $suffix = substr($rule, 1); // ".corp.local"
                if (strlen($suffix) > 1 && str_ends_with($normalizedHost, $suffix) && strlen($normalizedHost) > strlen($suffix)) {
                    return true;
                }
                continue;
            }
            if ($normalizedHost === $rule) {
                return true;
            }
        }
        return false;
    }

    /**
     * 检查解析出的 IP 是否命中白名单中的精确 IP、IPv4/IPv6 CIDR 或 * 规则
     *
     * @param string $ip
     * @param string[] $rules
     */
    public static function ipMatchesAllowRules(string $ip, array $rules): bool
    {
        if (empty($rules)) {
            return false;
        }
        $ipBin = @inet_pton(trim($ip, '[] '));
        if ($ipBin === false) {
            return false;
        }
        $embeddedIpv4Bin = strlen($ipBin) === 16 ? self::extractEmbeddedIpv4Bin($ipBin) : null;

        foreach ($rules as $rule) {
            if ($rule === '*') {
                return true;
            }
            if (str_contains($rule, '/')) {
                if (self::ipInCidr($ipBin, $rule)) {
                    return true;
                }
                if ($embeddedIpv4Bin !== null && self::ipInCidr($embeddedIpv4Bin, $rule)) {
                    return true;
                }
                continue;
            }
            if (filter_var($rule, FILTER_VALIDATE_IP) !== false) {
                $ruleBin = @inet_pton($rule);
                if ($ruleBin !== false && ($ruleBin === $ipBin || ($embeddedIpv4Bin !== null && $ruleBin === $embeddedIpv4Bin))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * 对 IP 进行安全分级：hard_blocked / private / public
     *
     * @param string $ip
     * @param string[] $configuredInfraIpBins
     * @return string
     */
    private static function classifyIp(string $ip, array $configuredInfraIpBins): string
    {
        $bin = @inet_pton($ip);
        if ($bin === false) {
            return 'hard_blocked';
        }

        if (in_array($bin, $configuredInfraIpBins, true)) {
            return 'hard_blocked';
        }

        if (strlen($bin) === 4) {
            return self::classifyIpv4Bin($bin, $configuredInfraIpBins);
        }

        if (strlen($bin) === 16) {
            // 先检查 IPv6 硬性禁止段（::1、::、fe80::/10、fd00:ec2::254/128、ff00::/8）
            foreach (self::HARD_BLOCKED_IPV6_CIDRS as $cidr) {
                if (self::ipInCidr($bin, $cidr)) {
                    return 'hard_blocked';
                }
            }

            // 检查内嵌 IPv4 的 IPv6 形式（IPv4-mapped ::ffff:0:0/96、IPv4-translated、NAT64 64:ff9b::/96、IPv4-compatible ::/96、6to4 2002::/16）
            $embeddedIpv4Bin = self::extractEmbeddedIpv4Bin($bin);
            if ($embeddedIpv4Bin !== null) {
                return self::classifyIpv4Bin($embeddedIpv4Bin, $configuredInfraIpBins);
            }

            // IPv6 私有段（ULA fc00::/7）
            foreach (self::PRIVATE_IPV6_CIDRS as $cidr) {
                if (self::ipInCidr($bin, $cidr)) {
                    return 'private';
                }
            }

            return 'public';
        }

        return 'hard_blocked';
    }

    /**
     * 对 4 字节 IPv4 二进制地址分级
     *
     * @param string $bin
     * @param string[] $configuredInfraIpBins
     * @return string
     */
    private static function classifyIpv4Bin(string $bin, array $configuredInfraIpBins): string
    {
        if (in_array($bin, $configuredInfraIpBins, true)) {
            return 'hard_blocked';
        }
        foreach (self::HARD_BLOCKED_IPV4_CIDRS as $cidr) {
            if (self::ipInCidr($bin, $cidr)) {
                return 'hard_blocked';
            }
        }
        foreach (self::PRIVATE_IPV4_CIDRS as $cidr) {
            if (self::ipInCidr($bin, $cidr)) {
                return 'private';
            }
        }
        return 'public';
    }

    /**
     * 从 IPv6 二进制地址提取内嵌的 4 字节 IPv4 地址（若存在）
     */
    public static function extractEmbeddedIpv4Bin(string $ipv6Bin): ?string
    {
        if (strlen($ipv6Bin) !== 16) {
            return null;
        }
        $prefix12 = substr($ipv6Bin, 0, 12);
        // ::ffff:0:0/96 (IPv4-mapped)
        if ($prefix12 === "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff") {
            return substr($ipv6Bin, 12, 4);
        }
        // ::ffff:0:0:0/96 (IPv4-translated, RFC2765)
        if ($prefix12 === "\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff\x00\x00") {
            return substr($ipv6Bin, 12, 4);
        }
        // 64:ff9b::/96 (NAT64 well-known prefix, RFC6052)
        if ($prefix12 === "\x00\x64\xff\x9b\x00\x00\x00\x00\x00\x00\x00\x00") {
            return substr($ipv6Bin, 12, 4);
        }
        // ::/96 (deprecated IPv4-compatible; :: and ::1 are excluded)
        if ($prefix12 === "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00") {
            $tail = substr($ipv6Bin, 12, 4);
            if ($tail !== "\x00\x00\x00\x00" && $tail !== "\x00\x00\x00\x01") {
                return $tail;
            }
            return null;
        }
        // 2002::/16 (6to4 embeds IPv4 in bytes 2..5)
        if (substr($ipv6Bin, 0, 2) === "\x20\x02") {
            return substr($ipv6Bin, 2, 4);
        }
        return null;
    }

    /**
     * 位级 CIDR 匹配（支持 IPv4 与 IPv6，严格校验前缀长度合法性）
     */
    public static function ipInCidr(string $ipBin, string $cidr): bool
    {
        $parts = explode('/', $cidr);
        if (count($parts) !== 2) {
            return false;
        }
        [$subnet, $prefixLen] = $parts;
        $subnet = trim($subnet, '[] ');
        $prefixLen = trim($prefixLen);
        if ($prefixLen === '' || preg_match('/^(?:0|[1-9][0-9]*)$/', $prefixLen) !== 1) {
            return false;
        }
        $subnetBin = @inet_pton($subnet);
        if ($subnetBin === false || strlen($subnetBin) !== strlen($ipBin)) {
            return false;
        }
        $bits = (int) $prefixLen;
        $maxBits = strlen($ipBin) * 8;
        if ($bits < 0 || $bits > $maxBits) {
            return false;
        }
        $fullBytes = intdiv($bits, 8);
        $remBits = $bits % 8;
        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subnetBin, 0, $fullBytes)) {
            return false;
        }
        if ($remBits > 0) {
            $mask = (0xFF << (8 - $remBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($subnetBin[$fullBytes]) & $mask)) {
                return false;
            }
        }
        return true;
    }

    /**
     * 默认 DNS 解析器（解析 A / AAAA 记录，兜底系统解析器以兼容 /etc/hosts 内网配置）
     *
     * @param string $host
     * @return string[]
     */
    private static function defaultDnsResolver(string $host): array
    {
        $ips = [];
        if (function_exists('dns_get_record')) {
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
            if (is_array($records)) {
                foreach ($records as $record) {
                    if (!empty($record['ip']) && is_string($record['ip'])) {
                        $ips[] = $record['ip'];
                    }
                    if (!empty($record['ipv6']) && is_string($record['ipv6'])) {
                        $ips[] = $record['ipv6'];
                    }
                }
            }
        }
        if (empty($ips) && function_exists('gethostbynamel')) {
            $v4 = @gethostbynamel($host);
            if (is_array($v4)) {
                $ips = array_merge($ips, $v4);
            }
        }
        return array_values(array_unique($ips));
    }
}
