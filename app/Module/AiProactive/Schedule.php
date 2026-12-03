<?php

namespace App\Module\AiProactive;

use App\Models\AiTrigger;
use App\Models\AiTriggerRun;
use App\Models\User;
use App\Module\AiProject\ProjectDuty;
use App\Module\Extranet;
use Carbon\Carbon;

/**
 * 调度：每分钟算出到点的（成员，项）和项目职责，写成待运行记录
 *
 * 同一项目、同一人、同一项、同一时刻只有一条（slot 唯一索引）；只看最近两分钟，崩溃重启后不补发更早错过的时刻。
 */
class Schedule
{
    /** 晨间简报默认只发给近几天上过线的人 */
    public const ACTIVE_DAYS = 7;

    /** 定时任务偶尔晚到时，再看上一分钟 */
    private const LOOKBACK_MINUTES = 1;

    /**
     * 写入到点的待运行记录
     *
     * @return int[] 本次需要投递的记录 id（含上一分钟还没跑的）
     */
    public static function queue(Carbon $now): array
    {
        if (!Routines::setting()['enabled']) {
            return [];
        }
        $rows = AiTrigger::get()->map(fn(AiTrigger $row) => [
            'id' => $row->id,
            'userid' => $row->userid,
            'key' => $row->key,
            'enabled' => (bool)$row->enabled,
            'schedule' => $row->schedule,
        ])->all();
        $slots = [];
        for ($i = self::LOOKBACK_MINUTES; $i >= 0; $i--) {
            $slot = $now->copy()->startOfMinute()->subMinutes($i);
            $slots[] = $slot;
            $active = null;
            $workday = self::isWorkday($slot);
            $items = array_merge(self::candidates($slot, $workday, $rows, function () use (&$active, $slot) {
                return $active ??= self::activeUserids($slot);
            }), ProjectDuty::candidates($slot, $workday));
            foreach ($items as $item) {
                AiTriggerRun::insertOrIgnore($item + [
                    'project_id' => 0,
                    'slot' => $slot->toDateTimeString(),
                    'status' => AiTriggerRun::PENDING,
                    'reason' => '',
                    'run_id' => '',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
        return AiTriggerRun::whereIn('slot', array_map(fn(Carbon $slot) => $slot->toDateTimeString(), $slots))
            ->whereStatus(AiTriggerRun::PENDING)
            ->pluck('id')->map('intval')->all();
    }

    /**
     * 某个时刻到点的（成员，项）
     *
     * @param array $rows 全部 ai_triggers：{id, userid, key, enabled, schedule}
     * @param callable $activeUserids 近期活跃、可用的成员 id（只在有默认开的内置项到点时才取）
     * @return array<int, array{userid: int, key: string, trigger_id: int}>
     */
    public static function candidates(Carbon $slot, bool $workday, array $rows, callable $activeUserids): array
    {
        $paused = [];
        $builtinRows = [];
        $customs = [];
        foreach ($rows as $row) {
            if ($row['key'] === Routines::PAUSE) {
                $row['enabled'] || $paused[$row['userid']] = true;
            } elseif ($row['key'] === Routines::CUSTOM) {
                $customs[] = $row;
            } elseif (isset(Routines::BUILTINS[$row['key']])) {
                $builtinRows[$row['key']][$row['userid']] = $row['enabled'];
            }
        }

        $items = [];
        foreach (Routines::BUILTINS as $key => $builtin) {
            if (!self::matches($builtin['schedule'], $slot, $workday)) {
                continue;
            }
            $choices = $builtinRows[$key] ?? [];
            $userids = $builtin['default']
                ? array_diff($activeUserids(), array_keys(array_filter($choices, fn($on) => !$on)))
                : array_keys(array_filter($choices));
            foreach (array_unique($userids) as $userid) {
                if (!isset($paused[$userid])) {
                    $items[] = ['userid' => intval($userid), 'key' => $key, 'trigger_id' => 0];
                }
            }
        }
        foreach ($customs as $row) {
            if ($row['enabled'] && !isset($paused[$row['userid']]) && self::matches($row['schedule'], $slot, $workday)) {
                $items[] = ['userid' => intval($row['userid']), 'key' => Routines::CUSTOM, 'trigger_id' => intval($row['id'])];
            }
        }
        return $items;
    }

    /**
     * 周期在这一分钟是否到点；time 可以是多个（内置项），weekly 的 days 为 1（周一）–7（周日）
     */
    public static function matches(array $schedule, Carbon $slot, bool $workday): bool
    {
        if (!in_array($slot->format('H:i'), (array)($schedule['time'] ?? []), true)) {
            return false;
        }
        return match ($schedule['repeat'] ?? '') {
            'daily' => true,
            'workday' => $workday,
            'weekly' => in_array($slot->dayOfWeekIso, array_map('intval', (array)($schedule['days'] ?? [])), true),
            default => false,
        };
    }

    /**
     * 工作日沿用签到的判断（节假日接口取不到时按周末算）
     */
    public static function isWorkday(Carbon $day): bool
    {
        return Extranet::isHoliday($day->format('Ymd')) <= 0;
    }

    /**
     * @return int[]
     */
    private static function activeUserids(Carbon $now): array
    {
        return User::whereBot(0)
            ->whereNull('disable_at')
            ->where('line_at', '>=', $now->copy()->subDays(self::ACTIVE_DAYS))
            ->pluck('userid')->map('intval')->all();
    }
}
