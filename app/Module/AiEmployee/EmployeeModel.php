<?php

namespace App\Module\AiEmployee;

use App\Models\Setting;

/**
 * 员工的模型：默认模型 + 可切换范围，只在已启用的模型来源里取
 *
 * 所有方法只依赖传入的模型来源设置（aibotSetting），不读库。
 */
class EmployeeModel
{
    public const RANGE_ALL = 'all';

    public const SOURCE_NAMES = [
        'dooai' => 'Doo AI',
        'openai' => 'ChatGPT',
        'claude' => 'Claude',
        'deepseek' => 'DeepSeek',
        'gemini' => 'Gemini',
        'grok' => 'Grok',
        'ollama' => 'Ollama',
        'zhipu' => '智谱清言',
        'qianwen' => '通义千问',
        'wenxin' => '文心一言',
    ];

    /**
     * 所有能用的模型：按来源顺序（Doo AI 在前）；每个来源的默认模型排在该来源最前
     *
     * @param array $setting
     * @return array<int, array{type: string, name: string, label: string, thinking: string}>
     */
    public static function enabled(array $setting): array
    {
        $models = [];
        foreach (array_keys(self::SOURCE_NAMES) as $type) {
            if (!Setting::isAIBotVendorEnabled($setting, $type)) {
                continue;
            }
            $list = Setting::AIBotModels2Array($setting[$type . '_models'] ?? '', false, true);
            $default = (string)($setting[$type . '_model'] ?? '');
            usort($list, fn($a, $b) => ($b['value'] === $default) <=> ($a['value'] === $default));
            foreach ($list as $item) {
                $models[] = [
                    'type' => $type,
                    'name' => $item['value'],
                    'label' => $item['label'],
                    'thinking' => $item['thinking'],
                ];
            }
        }
        return $models;
    }

    /**
     * 员工可以切换到的模型；默认模型总在其中
     *
     * @param array $config 员工的 model 字段
     * @param array $setting
     * @return array<int, array{type: string, name: string, label: string, thinking: string}>
     */
    public static function options(array $config, array $setting): array
    {
        $enabled = self::enabled($setting);
        $range = $config['range'] ?? self::RANGE_ALL;
        if (!is_array($range)) {
            return $enabled;
        }
        $default = self::find($config['default'] ?? [], $enabled);
        return array_values(array_filter($enabled, function ($model) use ($range, $default) {
            if ($default === $model) {
                return true;
            }
            foreach ($range as $item) {
                if (self::same($item, $model)) {
                    return true;
                }
            }
            return false;
        }));
    }

    /**
     * 本次用哪个模型：会话里选过且仍在范围内的 > 默认模型 > 范围内第一个
     *
     * @param array $config 员工的 model 字段
     * @param array $setting
     * @param array|null $selected 会话里选的 {type, name}
     * @return array{type: string, name: string, label: string, thinking: string}|null 没有能用的模型时为 null
     */
    public static function resolve(array $config, array $setting, ?array $selected = null): ?array
    {
        $options = self::options($config, $setting);
        if ($selected) {
            foreach ($options as $model) {
                if (self::same($selected, $model)) {
                    return $model;
                }
            }
        }
        return self::find($config['default'] ?? [], $options) ?? ($options[0] ?? null);
    }

    /**
     * 按 {type, name} 找模型；name 为空表示该来源的默认模型（列表里排最前）
     */
    private static function find(array $wanted, array $models): ?array
    {
        $type = (string)($wanted['type'] ?? '');
        $name = (string)($wanted['name'] ?? '');
        foreach ($models as $model) {
            if ($model['type'] === $type && ($name === '' || $model['name'] === $name)) {
                return $model;
            }
        }
        return null;
    }

    private static function same($wanted, array $model): bool
    {
        return is_array($wanted)
            && ($wanted['type'] ?? null) === $model['type']
            && ($wanted['name'] ?? null) === $model['name'];
    }
}
