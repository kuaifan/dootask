<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\Setting;
use App\Module\Base;
use App\Module\Doo;

/**
 * 后台功能（翻译、短文本、语音转文字）用哪个模型：管理员可以分别指定，默认“自动”
 *
 * 自动：Doo AI 优先，按网关的能力标签筛、价格档取最便宜的；没有 Doo AI 时按服务商的大致价格从低到高，
 * 用该服务商的默认模型；语音转文字只在支持转写的来源里选。指定的模型不再可用时回到自动。
 */
class BackgroundModel
{
    public const SETTING = 'aiBackgroundSetting';

    /** 翻译、会话标题等短文本、语音转文字 */
    public const FEATURES = ['translate', 'text', 'voice'];

    /** 没有 Doo AI 时选服务商的顺序：大致按价格从低到高 */
    private const TEXT_ORDER = ['deepseek', 'qianwen', 'zhipu', 'gemini', 'openai', 'grok', 'wenxin', 'claude', 'ollama'];

    /** ChatGPT 的转写模型，便宜的在前 */
    private const OPENAI_VOICE_MODELS = ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'];

    private const OPENAI_TEXT_MODEL = 'gpt-5.1-mini';

    /**
     * 某个后台功能本次用的模型来源，没有能用的返回 null
     *
     * @return array{vendor: string, model: string, api_key: string, base_url: string, agency: string}|null
     */
    public static function provider(string $feature): ?array
    {
        $setting = EmployeeService::modelSetting();
        $model = self::pick($feature, $setting, self::choices()[$feature] ?? null, self::gatewayModels($setting));
        return $model ? self::config($model, $setting) : null;
    }

    /**
     * 选模型：指定的且仍可用 > 自动
     *
     * @param array $setting 模型来源（aibotSetting）
     * @param array|null $choice 管理员指定的 {type, name}，null 为自动
     * @param array $gateway Doo AI 网关的模型列表（gatewayModels）
     * @return array{type: string, name: string}|null
     */
    public static function pick(string $feature, array $setting, ?array $choice, array $gateway): ?array
    {
        if ($choice) {
            foreach (self::options($feature, $setting, $gateway) as $option) {
                if ($option['type'] === ($choice['type'] ?? null) && $option['name'] === ($choice['name'] ?? null)) {
                    return ['type' => $option['type'], 'name' => $option['name']];
                }
            }
        }
        return self::auto($feature, $setting, $gateway);
    }

    /**
     * 自动规则
     *
     * @return array{type: string, name: string}|null
     */
    public static function auto(string $feature, array $setting, array $gateway): ?array
    {
        $voice = $feature === 'voice';
        if (self::usable($setting, 'dooai')) {
            $name = self::cheapest($gateway, $voice ? 'audio_transcribe' : 'chat');
            if ($name === null && !$voice) {
                $name = trim((string)($setting['dooai_model'] ?? '')) ?: null;
            }
            if ($name !== null) {
                return ['type' => 'dooai', 'name' => $name];
            }
        }
        if ($voice) {
            return self::usable($setting, 'openai') ? ['type' => 'openai', 'name' => self::OPENAI_VOICE_MODELS[0]] : null;
        }
        foreach (self::TEXT_ORDER as $type) {
            if (!self::usable($setting, $type)) {
                continue;
            }
            $name = $type === 'openai' ? self::openaiTextModel($setting) : trim((string)($setting[$type . '_model'] ?? ''));
            if ($name !== '') {
                return ['type' => $type, 'name' => $name];
            }
        }
        return null;
    }

    /**
     * 可以指定的模型
     *
     * @return array<int, array{type: string, name: string, label: string}>
     */
    public static function options(string $feature, array $setting, array $gateway): array
    {
        if ($feature !== 'voice') {
            return array_values(array_map(
                fn($model) => ['type' => $model['type'], 'name' => $model['name'], 'label' => $model['label']],
                array_filter(EmployeeModel::enabled($setting), fn($model) => self::usable($setting, $model['type']))
            ));
        }
        $options = [];
        if (self::usable($setting, 'dooai')) {
            foreach ($gateway as $model) {
                if (in_array('audio_transcribe', $model['capabilities'], true)) {
                    $options[] = ['type' => 'dooai', 'name' => $model['id'], 'label' => $model['label']];
                }
            }
        }
        if (self::usable($setting, 'openai')) {
            foreach (self::OPENAI_VOICE_MODELS as $name) {
                $options[] = ['type' => 'openai', 'name' => $name, 'label' => $name];
            }
        }
        return $options;
    }

    /**
     * 设置页的数据：每个功能的指定值、当前实际用的、可选项（功能名由插件界面翻译）
     */
    public static function state(): array
    {
        $setting = EmployeeService::modelSetting();
        $choices = self::choices();
        $gateway = self::gatewayModels($setting);
        $features = [];
        foreach (self::FEATURES as $feature) {
            $options = self::withSource(self::options($feature, $setting, $gateway));
            $current = self::pick($feature, $setting, $choices[$feature] ?? null, $gateway);
            $features[] = [
                'key' => $feature,
                'choice' => $choices[$feature] ?? null,
                'current' => $current ? self::describe($current, $options, $gateway) : null,
                'options' => $options,
            ];
        }
        return ['features' => $features];
    }

    /**
     * 保存指定值：传 null 或空表示自动
     *
     * @param array $input {feature: {type, name}|null}
     */
    public static function save(array $input): array
    {
        $setting = EmployeeService::modelSetting();
        $gateway = self::gatewayModels($setting);
        $choices = self::choices();
        foreach (self::FEATURES as $feature) {
            if (!array_key_exists($feature, $input)) {
                continue;
            }
            $value = $input[$feature];
            if (!is_array($value) || empty($value['type']) || empty($value['name'])) {
                $choices[$feature] = null;
                continue;
            }
            $wanted = ['type' => (string)$value['type'], 'name' => (string)$value['name']];
            $found = false;
            foreach (self::options($feature, $setting, $gateway) as $option) {
                if ($option['type'] === $wanted['type'] && $option['name'] === $wanted['name']) {
                    $found = true;
                    break;
                }
            }
            if (!$found) {
                throw new ApiException('所选模型不可用');
            }
            $choices[$feature] = $wanted;
        }
        Base::setting(self::SETTING, $choices);
        return self::state();
    }

    /**
     * 管理员指定的值
     *
     * @return array<string, array{type: string, name: string}|null>
     */
    private static function choices(): array
    {
        $saved = Base::setting(self::SETTING);
        $choices = [];
        foreach (self::FEATURES as $feature) {
            $value = is_array($saved) ? ($saved[$feature] ?? null) : null;
            $choices[$feature] = is_array($value) && !empty($value['type']) && !empty($value['name'])
                ? ['type' => (string)$value['type'], 'name' => (string)$value['name']]
                : null;
        }
        return $choices;
    }

    /**
     * 网关模型里带某个能力、价格档最低的；同档按网关的顺序
     */
    private static function cheapest(array $gateway, string $capability): ?string
    {
        $best = null;
        foreach ($gateway as $model) {
            if (!in_array($capability, $model['capabilities'], true)) {
                continue;
            }
            if ($best === null || $model['tier'] < $best['tier']) {
                $best = $model;
            }
        }
        return $best['id'] ?? null;
    }

    /**
     * 没开 Doo AI 时不请求网关
     */
    private static function gatewayModels(array $setting): array
    {
        return self::usable($setting, 'dooai') ? DooAi::models($setting) : [];
    }

    /**
     * 能被主程序直接调的来源：除 OpenAI、Doo AI 外都走管理员填的 OpenAI 兼容地址
     */
    private static function usable(array $setting, string $type): bool
    {
        if (!Setting::isAIBotVendorEnabled($setting, $type)) {
            return false;
        }
        return match ($type) {
            'openai' => true,
            'dooai' => trim((string)($setting['dooai_base_url'] ?? '')) !== '',
            default => trim((string)($setting[$type . '_base_url'] ?? '')) !== '',
        };
    }

    private static function openaiTextModel(array $setting): string
    {
        $models = Setting::AIBotModels2Array($setting['openai_models'] ?? '', true);
        if (in_array(self::OPENAI_TEXT_MODEL, $models, true)) {
            return self::OPENAI_TEXT_MODEL;
        }
        return trim((string)($setting['openai_model'] ?? '')) ?: ($models[0] ?? self::OPENAI_TEXT_MODEL);
    }

    private static function config(array $model, array $setting): array
    {
        $type = $model['type'];
        $key = trim((string)($setting[$type . '_key'] ?? ''));
        $baseUrl = trim((string)($setting[$type . '_base_url'] ?? ''));
        if ($type === 'openai' && $baseUrl === '') {
            $baseUrl = 'https://api.openai.com/v1';
        }
        if ($type === 'ollama' && $key === '') {
            $key = Base::strRandom(6);
        }
        return [
            'vendor' => $type,
            'model' => $model['name'],
            'api_key' => $key,
            'base_url' => rtrim($baseUrl, '/'),
            'agency' => trim((string)($setting[$type . '_agency'] ?? '')),
        ];
    }

    private static function withSource(array $options): array
    {
        return array_map(
            fn($option) => $option + ['source' => Doo::translate(EmployeeModel::SOURCE_NAMES[$option['type']] ?? $option['type'])],
            $options
        );
    }

    /**
     * 当前用的模型配上显示名：自动选中的 Doo AI 模型可能不在启用列表里，显示名从网关取
     */
    private static function describe(array $model, array $options, array $gateway): array
    {
        foreach ($options as $option) {
            if ($option['type'] === $model['type'] && $option['name'] === $model['name']) {
                return $option;
            }
        }
        $label = $model['name'];
        if ($model['type'] === 'dooai') {
            foreach ($gateway as $item) {
                if ($item['id'] === $model['name']) {
                    $label = $item['label'];
                    break;
                }
            }
        }
        return $model + [
            'label' => $label,
            'source' => Doo::translate(EmployeeModel::SOURCE_NAMES[$model['type']] ?? $model['type']),
        ];
    }
}
