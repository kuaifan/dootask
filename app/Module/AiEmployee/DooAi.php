<?php

namespace App\Module\AiEmployee;

use App\Module\Base;
use App\Module\Ihttp;
use Cache;
use Carbon\Carbon;

/**
 * Doo AI 网关：模型能力表、额度响应头
 */
class DooAi
{
    public const QUOTA_EXHAUSTED_MSG = 'Doo AI 额度已用完，请联系管理员购买额度';

    private const TIERS = ['free' => 0, 'low' => 1, 'medium' => 2, 'high' => 3];

    /**
     * 网关上这个令牌能用的全部模型（对话、向量、转写），缓存 10 分钟；取不到时为空并缓存 1 分钟
     *
     * @return array<int, array{id: string, label: string, capabilities: string[], tier: int}>
     */
    public static function models(array $setting): array
    {
        $key = trim((string)($setting['dooai_key'] ?? ''));
        $baseUrl = rtrim(trim((string)($setting['dooai_base_url'] ?? '')), '/');
        if ($key === '' || $baseUrl === '') {
            return [];
        }
        $cacheKey = 'dooaiModels::' . md5($baseUrl . '|' . $key);
        $cached = Cache::get($cacheKey);
        if (is_array($cached)) {
            return $cached;
        }
        $res = Ihttp::ihttp_request($baseUrl . '/models?kind=all', [], ['Authorization' => 'Bearer ' . $key], 15);
        $data = Base::isSuccess($res) ? Base::json2array($res['data']) : [];
        $models = self::parseModels(is_array($data['data'] ?? null) ? $data['data'] : []);
        Cache::put($cacheKey, $models, Carbon::now()->addMinutes($models ? 10 : 1));
        return $models;
    }

    /**
     * @return array<int, array{id: string, label: string, capabilities: string[], tier: int}>
     */
    public static function parseModels(array $items): array
    {
        $models = [];
        foreach ($items as $item) {
            $id = trim((string)($item['id'] ?? ''));
            if ($id === '') {
                continue;
            }
            $models[] = [
                'id' => $id,
                'label' => trim((string)($item['display_name'] ?? '')) ?: $id,
                'capabilities' => array_values(array_filter((array)($item['capabilities'] ?? []), 'is_string')),
                'tier' => self::TIERS[$item['price_tier'] ?? ''] ?? self::TIERS['medium'],
            ];
        }
        return $models;
    }

    /**
     * 从网关响应里取额度：最紧张那个桶的剩余比例（本次扣费前）、桶、重置时间；402 表示已用完
     *
     * @param array $headers 响应头，键不区分大小写
     * @return array{remaining: float|null, bucket: string, reset_at: string, exhausted: bool}|null 没有额度信息时为 null
     */
    public static function quotaFromResponse(array $headers, int $status): ?array
    {
        $headers = array_map(fn($value) => is_array($value) ? end($value) : $value, array_change_key_case($headers));
        $remaining = $headers['x-dooai-quota-remaining'] ?? null;
        $exhausted = $status === 402;
        if (!is_numeric($remaining) && !$exhausted) {
            return null;
        }
        return [
            'remaining' => is_numeric($remaining) ? (float)$remaining : null,
            'bucket' => (string)($headers['x-dooai-quota-bucket'] ?? ''),
            'reset_at' => (string)($headers['x-dooai-quota-reset-at'] ?? ''),
            'exhausted' => $exhausted,
        ];
    }
}
