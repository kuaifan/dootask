<?php

namespace App\Module\AppPush;

use App\Module\Base;
use App\Module\Doo;

/**
 * APP 推送标题与内容格式化（支持完整内容、隐私模式、自定义模板）
 */
class PushContentFormatter
{
    public const MODE_FULL = 'full';
    public const MODE_PRIVACY = 'privacy';
    public const MODE_CUSTOM = 'custom';

    public const MODES = [
        self::MODE_FULL,
        self::MODE_PRIVACY,
        self::MODE_CUSTOM,
    ];

    public const MAX_TITLE_LENGTH = 100;
    public const MAX_CONTENT_LENGTH = 200;

    /**
     * 当前推送内容模式：full（完整内容，默认）、privacy（隐私模式）、custom（自定义格式）
     */
    public static function contentMode(?array $setting = null): string
    {
        $setting = $setting ?? Base::setting('appPushSetting');
        $mode = is_string($setting['content_mode'] ?? null) ? $setting['content_mode'] : '';
        return match ($mode) {
            self::MODE_PRIVACY => self::MODE_PRIVACY,
            self::MODE_CUSTOM => self::MODE_CUSTOM,
            default => self::MODE_FULL,
        };
    }

    /**
     * 规范化推送内容格式配置并补齐默认值
     */
    public static function normalizeSetting(array $setting): array
    {
        return [
            'content_mode' => self::contentMode($setting),
            'custom_title' => self::singleLine(self::asString($setting['custom_title'] ?? '')),
            'custom_content' => self::singleLine(self::asString($setting['custom_content'] ?? '')),
            'custom_group_enable' => ($setting['custom_group_enable'] ?? '') === 'open' ? 'open' : 'close',
            'custom_group_title' => self::singleLine(self::asString($setting['custom_group_title'] ?? '')),
            'custom_group_content' => self::singleLine(self::asString($setting['custom_group_content'] ?? '')),
        ];
    }

    /**
     * 校验保存的推送内容格式配置，通过返回 null，失败返回错误文案键
     */
    public static function validate(array $input): ?string
    {
        $rawMode = $input['content_mode'] ?? '';
        if ($rawMode !== '' && (!is_string($rawMode) || !in_array($rawMode, self::MODES, true))) {
            return '推送内容模式错误';
        }
        $rawGroupEnable = $input['custom_group_enable'] ?? '';
        if ($rawGroupEnable !== '' && (!is_string($rawGroupEnable) || !in_array($rawGroupEnable, ['open', 'close'], true))) {
            return '群聊格式开关参数错误';
        }

        $title = self::singleLine(self::asString($input['custom_title'] ?? ''));
        $content = self::singleLine(self::asString($input['custom_content'] ?? ''));
        $groupTitle = self::singleLine(self::asString($input['custom_group_title'] ?? ''));
        $groupContent = self::singleLine(self::asString($input['custom_group_content'] ?? ''));

        if (mb_strlen($title) > self::MAX_TITLE_LENGTH || mb_strlen($groupTitle) > self::MAX_TITLE_LENGTH) {
            return '推送标题不能超过100个字符';
        }
        if (mb_strlen($content) > self::MAX_CONTENT_LENGTH || mb_strlen($groupContent) > self::MAX_CONTENT_LENGTH) {
            return '推送内容不能超过200个字符';
        }

        $doopush = $input['doopush'] ?? 'system';
        if ($doopush === 'close' || $rawMode !== self::MODE_CUSTOM) {
            return null;
        }

        if ($title === '') {
            return '推送标题不能为空';
        }
        if ($content === '') {
            return '推送内容不能为空';
        }
        if ($rawGroupEnable === 'open') {
            if ($groupTitle === '') {
                return '群聊推送标题不能为空';
            }
            if ($groupContent === '') {
                return '群聊推送内容不能为空';
            }
        }

        return null;
    }

    /**
     * 格式化单条 APP 推送的标题与正文；无有效内容时返回 null（不推送）
     *
     * @return array{title: string, body: string}|null
     */
    public static function format(
        string $sender,
        string $content,
        bool $isGroup = false,
        string $groupName = '',
        ?array $setting = null,
        ?string $appName = null
    ): ?array {
        $cleanContent = self::singleLine($content);
        if ($cleanContent === '') {
            return null;
        }

        $cleanSender = self::singleLine($sender);
        $cleanGroup = $isGroup ? self::singleLine($groupName) : '';
        $setting = $setting ?? Base::setting('appPushSetting');
        $mode = self::contentMode($setting);

        if ($mode === self::MODE_FULL) {
            if ($isGroup) {
                return [
                    'title' => $cleanGroup !== '' ? $cleanGroup : $cleanSender,
                    'body' => $cleanSender !== '' ? ($cleanSender . ': ' . $cleanContent) : $cleanContent,
                ];
            }
            return [
                'title' => $cleanSender,
                'body' => $cleanContent,
            ];
        }

        $app = self::singleLine($appName ?? self::appName());
        if ($app === '') {
            $app = 'DooTask';
        }

        if ($mode === self::MODE_PRIVACY) {
            return [
                'title' => $app,
                'body' => Doo::translate('您有一条新消息'),
            ];
        }

        // MODE_CUSTOM：单次替换（strtr），避免消息正文里含占位符触发二次替换
        $normalized = self::normalizeSetting($setting);
        $useGroup = $isGroup && $normalized['custom_group_enable'] === 'open';
        $titleTpl = $useGroup ? $normalized['custom_group_title'] : $normalized['custom_title'];
        $contentTpl = $useGroup ? $normalized['custom_group_content'] : $normalized['custom_content'];

        $vars = [
            '{app}' => $app,
            '{dialog}' => $isGroup ? ($cleanGroup !== '' ? $cleanGroup : $cleanSender) : $cleanSender,
            '{sender}' => $cleanSender,
            '{group}' => $cleanGroup,
            '{content}' => $cleanContent,
        ];

        $renderedTitle = self::singleLine(strtr($titleTpl, $vars));
        $renderedBody = self::singleLine(strtr($contentTpl, $vars));

        // 变量为空导致渲染结果为空时，回退到安全默认值，绝不回退明文正文也不静默丢推送
        return [
            'title' => $renderedTitle !== '' ? $renderedTitle : $app,
            'body' => $renderedBody !== '' ? $renderedBody : Doo::translate('您有一条新消息'),
        ];
    }

    public static function appName(): string
    {
        $alias = trim(self::asString(Base::settingFind('system', 'system_alias')));
        if ($alias !== '') {
            return $alias;
        }
        $configName = trim(self::asString(config('app.name')));
        return $configName !== '' ? $configName : 'DooTask';
    }

    private static function singleLine(string $text): string
    {
        return trim(str_replace(["\r\n", "\r", "\n"], '', $text));
    }

    private static function asString(mixed $value): string
    {
        return is_scalar($value) ? (string)$value : '';
    }
}
