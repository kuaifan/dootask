<?php

namespace App\Module;

use App\Models\User;
use App\Models\UserBot;
use App\Services\RequestContext;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Request;

/**
 * msg__stream 的 stream_url 校验与规范化模块
 */
class StreamUrlValidator
{
    /**
     * 校验并规范化 msg__stream 的 stream_url 参数
     *
     * @param string $streamUrl
     * @param string $source
     * @param User $user
     * @return string|null
     */
    public static function validate(string $streamUrl, string $source, User $user): ?string
    {
        $streamUrl = trim($streamUrl);
        if ($streamUrl === '' || strlen($streamUrl) > 2048) {
            return null;
        }
        if (preg_match('/[\x00-\x20\x7f\\\\]|\s/u', $streamUrl)) {
            return null;
        }
        if (str_contains($streamUrl, '..') || str_contains(rawurldecode($streamUrl), '..')) {
            return null;
        }

        if ($source === 'ai') {
            if (preg_match('/^[a-z][a-z0-9+.-]*:/i', $streamUrl) || str_starts_with($streamUrl, '//') || str_contains($streamUrl, '//')) {
                return null;
            }
            if ($streamUrl === '/ai' || $streamUrl === '/ai/' || str_starts_with($streamUrl, '/ai?') || str_starts_with($streamUrl, '/ai#')) {
                return null;
            }
            if (str_starts_with($streamUrl, '/ai/')) {
                $normalized = $streamUrl;
            } elseif (str_starts_with($streamUrl, '/')) {
                $normalized = '/ai' . $streamUrl;
            } else {
                return null;
            }
            $parsed = @parse_url($normalized);
            if (!is_array($parsed)) {
                return null;
            }
            if (isset($parsed['scheme']) || isset($parsed['host']) || isset($parsed['user']) || isset($parsed['pass']) || isset($parsed['port'])) {
                return null;
            }
            $path = (string) ($parsed['path'] ?? '');
            if (!str_starts_with($path, '/ai/') || strlen($path) <= 4 || str_contains($path, '//')) {
                return null;
            }
            return $normalized;
        }

        // $source !== 'ai'：允许安全站内相对路径（以单 '/' 开头且非 '//'）
        if (str_starts_with($streamUrl, '/')) {
            if (str_starts_with($streamUrl, '//')) {
                return null;
            }
            $parsed = @parse_url($streamUrl);
            if (!is_array($parsed)) {
                return null;
            }
            if (isset($parsed['scheme']) || isset($parsed['host']) || isset($parsed['user']) || isset($parsed['pass']) || isset($parsed['port'])) {
                return null;
            }
            $path = (string) ($parsed['path'] ?? '');
            if (!str_starts_with($path, '/') || strlen($path) <= 1 || str_contains($path, '//')) {
                return null;
            }
            return $streamUrl;
        }

        // 仅机器人允许 http(s):// 且 host 匹配本站 host 或机器人已配置的 webhook_url host
        if (!empty($user->bot) && preg_match('/^https?:\/\//i', $streamUrl)) {
            $parsed = @parse_url($streamUrl);
            if (!is_array($parsed)) {
                return null;
            }
            $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
            $rawHost = (string) ($parsed['host'] ?? '');
            if (!in_array($scheme, ['http', 'https'], true) || $rawHost === '') {
                return null;
            }
            if (isset($parsed['user']) || isset($parsed['pass'])) {
                return null;
            }
            $targetHost = strtolower(rtrim(trim($rawHost, '[]'), '.'));
            if ($targetHost === '') {
                return null;
            }
            if (in_array($targetHost, self::allowedStreamHostsForBot($user), true)) {
                return $streamUrl;
            }
        }

        return null;
    }

    /**
     * 获取机器人流式地址允许的目标 host（本站 host + 机器人已配置的 webhook_url host）
     *
     * @param User $user
     * @return string[]
     */
    private static function allowedStreamHostsForBot(User $user): array
    {
        $hosts = [];
        $addHost = static function (?string $candidate) use (&$hosts): void {
            if (!is_string($candidate) || $candidate === '') {
                return;
            }
            $normalized = strtolower(rtrim(trim($candidate, '[] '), '.'));
            if ($normalized !== '') {
                $hosts[] = $normalized;
            }
        };

        $addHost(Request::getHost());

        $appUrl = RequestContext::replaceBaseUrl((string) config('app.url', ''));
        if ($appUrl !== '') {
            $appHost = parse_url($appUrl, PHP_URL_HOST);
            $addHost(is_string($appHost) ? $appHost : null);
        }

        $cachedBaseUrl = Cache::get('RequestContext::base_url');
        if (is_string($cachedBaseUrl) && $cachedBaseUrl !== '') {
            $cachedHost = parse_url($cachedBaseUrl, PHP_URL_HOST);
            $addHost(is_string($cachedHost) ? $cachedHost : null);
        }

        $webhookUrls = UserBot::whereBotId($user->userid)->pluck('webhook_url');
        foreach ($webhookUrls as $webhookUrl) {
            if (is_string($webhookUrl) && preg_match('/^https?:\/\//i', $webhookUrl)) {
                $webhookHost = parse_url($webhookUrl, PHP_URL_HOST);
                $addHost(is_string($webhookHost) ? $webhookHost : null);
            }
        }

        return array_values(array_unique($hosts));
    }
}
