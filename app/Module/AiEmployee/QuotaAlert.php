<?php

namespace App\Module\AiEmployee;

use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use Cache;
use Carbon\Carbon;

/**
 * Doo AI 额度提醒：最紧张的桶降到 20% 以下、用完时，各给管理员发一次系统消息
 *
 * 同一个桶的同一个周期（桶 + 重置时间）每档只发一次；周期重置后重置时间变了，可以再提醒。
 * 网关头里是扣费前的余量，所以“用完”要等下一次请求的 0 或 402 才能看到。
 */
class QuotaAlert
{
    public const LOW = 0.2;

    private const TEXTS = [
        'low' => [
            'rolling_5h' => 'Doo AI 的 5 小时额度剩余不到 20%，将在 (*) 重置。可以在 AI 应用的「模型来源」里购买额度。',
            'weekly' => 'Doo AI 的每周额度剩余不到 20%，将在 (*) 重置。可以在 AI 应用的「模型来源」里购买额度。',
        ],
        'empty' => [
            'rolling_5h' => 'Doo AI 的 5 小时额度已用完，(*) 重置前 AI 员工和后台功能无法使用 Doo AI。可以在 AI 应用的「模型来源」里购买额度。',
            'weekly' => 'Doo AI 的每周额度已用完，(*) 重置前 AI 员工和后台功能无法使用 Doo AI。可以在 AI 应用的「模型来源」里购买额度。',
            '' => 'Doo AI 的额度已用完，AI 员工和后台功能暂时无法使用 Doo AI。可以在 AI 应用的「模型来源」里购买额度。',
        ],
    ];

    /**
     * 收到一次网关的额度信息（DooAi::quotaFromResponse 的结果，或插件回调里的 quota）
     */
    public static function observe($quota): void
    {
        $level = self::level($quota);
        if ($level === null) {
            return;
        }
        $bucket = (string)($quota['bucket'] ?? '');
        $resetAt = self::resetAt((string)($quota['reset_at'] ?? ''));
        if (!self::claim($level, $bucket, $resetAt)) {
            return;
        }
        self::notify($level, $bucket, $resetAt);
    }

    /**
     * 该发哪一档，不用发时为 null
     */
    public static function level($quota): ?string
    {
        if (!is_array($quota)) {
            return null;
        }
        $remaining = $quota['remaining'] ?? null;
        if (!empty($quota['exhausted']) || (is_numeric($remaining) && $remaining <= 0)) {
            return 'empty';
        }
        if (is_numeric($remaining) && $remaining <= self::LOW) {
            return 'low';
        }
        return null;
    }

    /**
     * 抢这一档的发送权；用完时把“不到 20%”也记成已发，避免先收到用完再收到快用完
     *
     * 没有桶（只有积分）时按天去重。
     */
    public static function claim(string $level, string $bucket, ?Carbon $resetAt): bool
    {
        $cycle = $bucket !== '' && $resetAt ? $bucket . ':' . $resetAt->timestamp : 'day:' . date('Ymd');
        $ttl = $resetAt && $resetAt->isFuture() ? $resetAt->copy()->addDay() : Carbon::now()->addDays(2);
        if (!Cache::add("dooaiQuotaAlert::{$cycle}:{$level}", 1, $ttl)) {
            return false;
        }
        if ($level === 'empty') {
            Cache::add("dooaiQuotaAlert::{$cycle}:low", 1, $ttl);
        }
        return true;
    }

    private static function notify(string $level, string $bucket, ?Carbon $resetAt): void
    {
        $bot = User::botGetOrCreate('system-msg');
        if (!$bot) {
            return;
        }
        $texts = self::TEXTS[$level];
        $text = $resetAt && isset($texts[$bucket]) ? $texts[$bucket] : ($texts[''] ?? $texts['weekly']);
        $time = $resetAt ? $resetAt->copy()->setTimezone(config('app.timezone'))->format('Y-m-d H:i') : '';
        User::where('identity', 'like', '%,admin,%')->whereBot(0)->whereNull('disable_at')->get()
            ->each(function (User $admin) use ($bot, $text, $time) {
                $dialog = WebSocketDialog::checkUserDialog($bot, $admin->userid);
                if (!$dialog) {
                    return;
                }
                // 存原文和重置时间，客户端按语言翻译
                WebSocketDialogMsg::sendMsg(null, $dialog->id, 'template', [
                    'type' => 'content',
                    'content' => [['content' => $text, 'args' => [$time]]],
                ], $bot->userid);
            });
    }

    private static function resetAt(string $value): ?Carbon
    {
        if ($value === '') {
            return null;
        }
        try {
            return Carbon::parse($value);
        } catch (\Throwable) {
            return null;
        }
    }
}
