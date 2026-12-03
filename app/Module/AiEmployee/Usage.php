<?php

namespace App\Module\AiEmployee;

use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * AI 用量：按天、功能、员工、成员汇总次数和 token，给 AI 应用「用量」页用
 *
 * 插件的运行在回调时记（同一个 run 只记一次），后台功能在请求成功后记；被每人上限拦下的也记一笔。
 */
class Usage
{
    public const PRIVATE = 'private';
    public const FLOATER = 'floater';
    public const GROUP = 'group';
    public const PROACTIVE = 'proactive';
    public const COMPOSE = 'compose';
    public const INVOKE = 'invoke';
    public const TRANSLATE = 'translate';
    public const TITLE = 'title';
    public const TRANSCRIBE = 'transcribe';
    public const BACKGROUND = 'background';
    public const PROJECT = 'project';
    public const TASK = 'task';

    public const FEATURES = [
        self::PRIVATE, self::FLOATER, self::GROUP, self::PROACTIVE, self::PROJECT, self::TASK, self::COMPOSE,
        self::INVOKE, self::TRANSLATE, self::TITLE, self::TRANSCRIBE, self::BACKGROUND,
    ];

    public const DAYS = [7, 30];
    private const KEEP_DAYS = 90;
    private const TABLE = 'ai_usage_daily';

    /**
     * 记一笔
     *
     * @param string $feature 见 FEATURES
     * @param int $employee 员工的机器人账号，后台功能为 0
     * @param int $userid 成员，取不到时为 0
     * @param int $tokens
     * @param bool $limited 被每人上限拦下（不算一次运行）
     */
    public static function record(string $feature, int $employee, int $userid, int $tokens = 0, bool $limited = false): void
    {
        if (!in_array($feature, self::FEATURES, true)) {
            return;
        }
        $now = Carbon::now();
        DB::table(self::TABLE)->upsert([[
            'date' => $now->toDateString(),
            'feature' => $feature,
            'employee_userid' => max(0, $employee),
            'userid' => max(0, $userid),
            'runs' => $limited ? 0 : 1,
            'tokens' => max(0, $tokens),
            'limited' => $limited ? 1 : 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]], ['date', 'feature', 'employee_userid', 'userid'], [
            'runs' => DB::raw('runs + VALUES(runs)'),
            'tokens' => DB::raw('tokens + VALUES(tokens)'),
            'limited' => DB::raw('limited + VALUES(limited)'),
            'updated_at' => DB::raw('VALUES(updated_at)'),
        ]);
        if (Cache::add('ai-usage-cleanup:' . $now->format('Ymd'), 1, $now->copy()->addDay())) {
            DB::table(self::TABLE)->where('date', '<', $now->copy()->subDays(self::KEEP_DAYS)->toDateString())->delete();
        }
    }

    /**
     * 插件运行到终态时记账：功能、员工、成员由主程序建运行时写进回调 meta
     *
     * @param array $result 插件回调结果
     * @param array $meta 回调 meta：feature、employee、initiator
     */
    public static function recordRun(array $result, array $meta): void
    {
        $runId = (string)($result['run_id'] ?? '');
        $feature = (string)($meta['feature'] ?? '');
        if ($runId === '' || $feature === '' || !in_array($result['status'] ?? '', ['done', 'error', 'cancelled'], true)) {
            return;
        }
        if (!Cache::add('ai-usage-run:' . $runId, 1, now()->addDays(2))) {
            return;
        }
        self::record($feature, intval($meta['employee'] ?? 0), intval($meta['initiator'] ?? 0), self::tokens($result['usage'] ?? null));
    }

    /**
     * 插件 usage（input_tokens + output_tokens）或 OpenAI 兼容接口 usage（total_tokens）里的 token 数
     */
    public static function tokens($usage): int
    {
        if (!is_array($usage)) {
            return 0;
        }
        if (isset($usage['total_tokens'])) {
            return intval($usage['total_tokens']);
        }
        return intval($usage['input_tokens'] ?? $usage['prompt_tokens'] ?? 0) + intval($usage['output_tokens'] ?? $usage['completion_tokens'] ?? 0);
    }

    /**
     * 近 N 天汇总
     *
     * @param int $days 7 或 30
     * @return array
     */
    public static function summary(int $days): array
    {
        $days = in_array($days, self::DAYS, true) ? $days : 30;
        $since = Carbon::today()->subDays($days - 1);
        $base = fn() => DB::table(self::TABLE)->where('date', '>=', $since->toDateString());
        $sum = 'SUM(runs) as runs, SUM(tokens) as tokens';
        $rows = fn(string $column) => $base()
            ->selectRaw("{$column}, {$sum}")
            ->groupBy($column)
            ->havingRaw('SUM(runs) > 0')
            ->orderByDesc('runs')
            ->get()
            ->map(fn($row) => [$column => is_numeric($row->{$column}) ? intval($row->{$column}) : $row->{$column}, 'runs' => intval($row->runs), 'tokens' => intval($row->tokens)])
            ->all();

        $daily = $base()->selectRaw("date, {$sum}")->groupBy('date')->get()->keyBy(fn($row) => (string)$row->date);
        $trend = [];
        for ($day = $since->copy(); $day->lte(Carbon::today()); $day->addDay()) {
            $row = $daily->get($day->toDateString());
            $trend[] = ['date' => $day->toDateString(), 'runs' => intval($row->runs ?? 0), 'tokens' => intval($row->tokens ?? 0)];
        }

        $users = array_values(array_filter($rows('userid'), fn($row) => $row['userid'] > 0));
        $limited = $base()
            ->where('limited', '>', 0)
            ->where('userid', '>', 0)
            ->selectRaw('userid, employee_userid, SUM(limited) as times, COUNT(DISTINCT date) as days, MAX(date) as last_date')
            ->groupBy('userid', 'employee_userid')
            ->orderByDesc('times')
            ->limit(50)
            ->get()
            ->map(fn($row) => [
                'userid' => intval($row->userid),
                'employee' => intval($row->employee_userid),
                'times' => intval($row->times),
                'days' => intval($row->days),
                'last_date' => (string)$row->last_date,
            ])
            ->all();

        return [
            'days' => $days,
            'runs' => array_sum(array_column($trend, 'runs')),
            'tokens' => array_sum(array_column($trend, 'tokens')),
            'members' => count($users),
            'trend' => $trend,
            'features' => $rows('feature'),
            'employees' => array_values(array_map(
                fn($row) => ['userid' => $row['employee_userid'], 'runs' => $row['runs'], 'tokens' => $row['tokens']],
                array_filter($rows('employee_userid'), fn($row) => $row['employee_userid'] > 0)
            )),
            'users' => $users,
            'limited' => $limited,
        ];
    }
}
