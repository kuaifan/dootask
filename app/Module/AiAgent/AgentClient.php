<?php

namespace App\Module\AiAgent;

use App\Exceptions\ApiException;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;

/**
 * AI 插件 Run 接口客户端（插件密钥鉴权，见插件 engine/api.py）
 */
class AgentClient
{
    const BASE_URL = 'http://nginx/ai';

    /** 主程序 ↔ 插件派生密钥：sha256(APP_KEY:agent) */
    public static function key(): string
    {
        return hash('sha256', config('app.key') . ':agent');
    }

    public static function verify(string $authorization): bool
    {
        $token = trim(preg_replace('/^Bearer\s+/i', '', $authorization));
        return $token !== '' && hash_equals(self::key(), $token);
    }

    /**
     * @return array{run_id: string, stream_token: string}
     */
    public static function createRun(array $payload): array
    {
        return self::request('POST', '/runs', $payload, 30);
    }

    /** 查询 Run；不存在（已过期或插件丢失）返回 null */
    public static function getRun(string $runId): ?array
    {
        return self::request('GET', '/runs/' . rawurlencode($runId), null, 15, true);
    }

    public static function cancel(string $runId): array
    {
        return self::request('POST', '/runs/' . rawurlencode($runId) . '/cancel');
    }

    /** 提交确认结果（AG-UI resume：interruptId 即确认项 ID） */
    public static function resume(string $runId, string $confirmId, bool $approved, int $by): array
    {
        return self::request('POST', '/runs/' . rawurlencode($runId) . '/resume', [
            'resume' => [[
                'interruptId' => $confirmId,
                'status' => 'resolved',
                'payload' => ['approved' => $approved],
            ]],
            'by' => $by,
        ]);
    }

    /** 清空一个线程的上下文 */
    public static function resetThread(string $threadId): void
    {
        self::request('POST', '/threads/reset', ['thread_id' => $threadId]);
    }

    /** 前端订阅事件流的地址（经 nginx 的 /ai/ 转发到插件） */
    public static function eventsUrl(string $runId, string $streamToken): string
    {
        return '/ai/runs/' . rawurlencode($runId) . '/events?token=' . rawurlencode($streamToken);
    }

    private static function request(string $method, string $path, ?array $body = null, int $timeout = 15, bool $nullOnNotFound = false): ?array
    {
        $options = [
            'headers' => ['Authorization' => 'Bearer ' . self::key()],
            'timeout' => $timeout,
            'http_errors' => false,
        ];
        if ($body !== null) {
            $options['json'] = $body;
        }
        try {
            $response = (new Client())->request($method, self::BASE_URL . $path, $options);
        } catch (GuzzleException $e) {
            throw new ApiException('AI 服务连接失败，请稍后再试');
        }
        $status = $response->getStatusCode();
        $data = json_decode((string)$response->getBody(), true);
        if ($status === 404 && !isset($data['ok'])) {
            // 旧版插件没有 /runs 接口
            throw new ApiException('AI 应用版本过低，请升级「AI Assistant」应用后再试');
        }
        if (!is_array($data) || empty($data['ok'])) {
            if ($nullOnNotFound && ($data['code'] ?? '') === 'not_found') {
                return null;
            }
            throw new ApiException(is_array($data) ? ($data['message'] ?? 'AI 服务异常') : 'AI 服务异常');
        }
        return $data['data'] ?? [];
    }
}
