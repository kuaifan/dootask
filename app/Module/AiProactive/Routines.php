<?php

namespace App\Module\AiProactive;

use App\Exceptions\ApiException;
use App\Models\AiTrigger;
use App\Module\Base;

/**
 * AI 助手的个人职责：内置项、自定义项、个人开关、管理员设置
 *
 * 内置项不预先建行：用户改过开关才写一行（key 为内置项的键）；key = all 一行表示暂停全部；
 * 自定义项 key = custom。
 */
class Routines
{
    public const SETTING = 'aiProactiveSetting';

    public const PAUSE = 'all';
    public const CUSTOM = 'custom';

    public const MORNING_BRIEF = 'morning_brief';
    public const DAY_WRAP = 'day_wrap';
    public const WEEKLY_DRAFT = 'weekly_draft';
    public const FOLLOWUP = 'followup';

    /** 内置项：到点时刻（time 可以是多个）、默认开关 */
    public const BUILTINS = [
        self::MORNING_BRIEF => ['schedule' => ['repeat' => 'workday', 'days' => [], 'time' => '09:00'], 'default' => true],
        self::DAY_WRAP => ['schedule' => ['repeat' => 'workday', 'days' => [], 'time' => '18:00'], 'default' => false],
        self::WEEKLY_DRAFT => ['schedule' => ['repeat' => 'weekly', 'days' => [5], 'time' => '17:00'], 'default' => false],
        self::FOLLOWUP => ['schedule' => ['repeat' => 'workday', 'days' => [], 'time' => ['10:00', '16:00']], 'default' => false],
    ];

    /** 内置项的名称（消息里的来源、简报里提到被拦下的消息） */
    public const NAMES = [
        self::MORNING_BRIEF => '晨间简报',
        self::DAY_WRAP => '下班收尾',
        self::WEEKLY_DRAFT => '周报草稿',
        self::FOLLOWUP => '跟进我派出的事',
    ];

    public const CUSTOM_LIMIT = 10;
    private const TITLE_MAX = 50;
    private const PROMPT_MAX = 500;
    private const REPEATS = ['daily', 'workday', 'weekly'];

    private const DEFAULT_SETTING = ['enabled' => true, 'daily_limit' => 10];
    private const DAILY_LIMIT_MAX = 100;

    /**
     * 管理员设置：总开关、每人每天运行上限
     *
     * @return array{enabled: bool, daily_limit: int}
     */
    public static function setting(): array
    {
        $saved = Base::setting(self::SETTING);
        $saved = is_array($saved) ? $saved : [];
        return [
            'enabled' => (bool)($saved['enabled'] ?? self::DEFAULT_SETTING['enabled']),
            'daily_limit' => max(1, intval($saved['daily_limit'] ?? self::DEFAULT_SETTING['daily_limit'])),
        ];
    }

    public static function saveSetting(array $input): array
    {
        $setting = self::setting();
        if (array_key_exists('enabled', $input)) {
            $setting['enabled'] = (bool)$input['enabled'];
        }
        if (array_key_exists('daily_limit', $input)) {
            $limit = intval($input['daily_limit']);
            if ($limit < 1 || $limit > self::DAILY_LIMIT_MAX) {
                throw new ApiException('每人每天运行上限需在 1–100 之间');
            }
            $setting['daily_limit'] = $limit;
        }
        Base::setting(self::SETTING, $setting);
        return $setting;
    }

    /**
     * 某人的设置：是否暂停、内置项开关、自定义项
     */
    public static function state(int $userid): array
    {
        $rows = AiTrigger::whereUserid($userid)->orderBy('id')->get();
        $builtins = [];
        foreach (self::BUILTINS as $key => $builtin) {
            $builtins[] = [
                'key' => $key,
                'enabled' => self::builtinEnabled($key, $rows->firstWhere('key', $key)),
                'schedule' => $builtin['schedule'],
            ];
        }
        return [
            'enabled' => self::setting()['enabled'],
            'paused' => self::paused($rows->firstWhere('key', self::PAUSE)),
            'builtins' => $builtins,
            'customs' => $rows->where('key', self::CUSTOM)->values()->map(fn(AiTrigger $row) => self::customOf($row))->all(),
            'custom_limit' => self::CUSTOM_LIMIT,
        ];
    }

    /**
     * 开关：key 为内置项、all（暂停全部，enabled=false 表示暂停）或自定义项的 id
     */
    public static function toggle(int $userid, string $key, bool $enabled): void
    {
        if (ctype_digit($key)) {
            $row = self::ownCustom($userid, intval($key));
            $row->enabled = $enabled ? 1 : 0;
            $row->save();
            return;
        }
        if ($key !== self::PAUSE && !isset(self::BUILTINS[$key])) {
            throw new ApiException('参数错误');
        }
        AiTrigger::updateInsert(['userid' => $userid, 'key' => $key], ['enabled' => $enabled ? 1 : 0]);
    }

    /**
     * 新建或修改自定义项
     *
     * @param array $params {id?, title, prompt, schedule, enabled?}
     */
    public static function saveCustom(int $userid, array $params): array
    {
        $title = trim((string)($params['title'] ?? ''));
        $prompt = trim((string)($params['prompt'] ?? ''));
        if ($prompt === '') {
            throw new ApiException('请填写要做的事');
        }
        if (mb_strlen($prompt) > self::PROMPT_MAX) {
            throw new ApiException('要做的事最多 500 个字');
        }
        if ($title === '') {
            $title = mb_substr(preg_replace('/\s+/u', ' ', $prompt), 0, 20);
        }
        $fields = [
            'title' => mb_substr($title, 0, self::TITLE_MAX),
            'prompt' => $prompt,
            'schedule' => self::normalizeSchedule($params['schedule'] ?? null),
        ];
        if (array_key_exists('enabled', $params)) {
            $fields['enabled'] = $params['enabled'] ? 1 : 0;
        }
        $id = intval($params['id'] ?? 0);
        if ($id > 0) {
            $row = self::ownCustom($userid, $id);
        } else {
            if (AiTrigger::whereUserid($userid)->where('key', self::CUSTOM)->count() >= self::CUSTOM_LIMIT) {
                throw new ApiException('自定义项最多 10 条');
            }
            $row = AiTrigger::createInstance(['userid' => $userid, 'key' => self::CUSTOM, 'enabled' => 1]);
        }
        $row->updateInstance($fields);
        $row->save();
        return self::customOf($row->refresh());
    }

    public static function deleteCustom(int $userid, int $id): void
    {
        self::ownCustom($userid, $id)->delete();
    }

    public static function ownCustom(int $userid, int $id): AiTrigger
    {
        $row = AiTrigger::whereId($id)->whereUserid($userid)->where('key', self::CUSTOM)->first();
        if (!$row) {
            throw new ApiException('自定义项不存在');
        }
        return $row;
    }

    /**
     * 周期：{repeat: daily|workday|weekly, days: 周几（1–7，仅 weekly）, time: HH:mm}
     */
    public static function normalizeSchedule($value): array
    {
        $value = is_array($value) ? $value : Base::json2array((string)$value);
        $repeat = (string)($value['repeat'] ?? '');
        $time = (string)($value['time'] ?? '');
        if (!in_array($repeat, self::REPEATS, true) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            throw new ApiException('请选择周期和时间');
        }
        $days = [];
        if ($repeat === 'weekly') {
            $days = array_values(array_unique(array_filter(
                array_map('intval', (array)($value['days'] ?? [])),
                fn($day) => $day >= 1 && $day <= 7
            )));
            sort($days);
            if (!$days) {
                throw new ApiException('请选择每周哪几天');
            }
        }
        return ['repeat' => $repeat, 'days' => $days, 'time' => $time];
    }

    /**
     * 内置项当前是否开着：没改过时按默认
     */
    public static function builtinEnabled(string $key, ?AiTrigger $row): bool
    {
        return $row ? (bool)$row->enabled : self::BUILTINS[$key]['default'];
    }

    public static function paused(?AiTrigger $row): bool
    {
        return $row !== null && !$row->enabled;
    }

    private static function customOf(AiTrigger $row): array
    {
        return [
            'id' => $row->id,
            'title' => $row->title,
            'prompt' => (string)$row->prompt,
            'schedule' => $row->schedule,
            'enabled' => (bool)$row->enabled,
        ];
    }
}
