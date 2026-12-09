<?php

namespace Tests\Unit;

use App\Models\AiFollowupIgnore;
use App\Models\AiTriggerRun;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use App\Module\AiProactive\Compose;
use App\Module\AiProactive\Dispatcher;
use App\Module\AiProactive\Facts;
use App\Module\AiProactive\Routines;
use App\Module\AiProactive\Schedule;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class AiProactiveTest extends TestCase
{
    use DatabaseTransactions;

    /** 2026-11-23 是周一 */
    private const MONDAY = '2026-11-23';

    private function at(string $time, string $date = self::MONDAY): Carbon
    {
        return Carbon::parse("$date $time");
    }

    private function row(int $id, int $userid, string $key, bool $enabled, ?array $schedule = null): array
    {
        return compact('id', 'userid', 'key', 'enabled', 'schedule');
    }

    public function test_schedule_matches_time_and_repeat(): void
    {
        $workday = ['repeat' => 'workday', 'days' => [], 'time' => '09:00'];
        $this->assertTrue(Schedule::matches($workday, $this->at('09:00'), true));
        $this->assertFalse(Schedule::matches($workday, $this->at('09:00'), false));
        $this->assertFalse(Schedule::matches($workday, $this->at('09:01'), true));

        $this->assertTrue(Schedule::matches(['repeat' => 'daily', 'days' => [], 'time' => '07:30'], $this->at('07:30'), false));

        $weekly = ['repeat' => 'weekly', 'days' => [1, 3], 'time' => '09:30'];
        $this->assertTrue(Schedule::matches($weekly, $this->at('09:30'), false));
        $this->assertTrue(Schedule::matches($weekly, $this->at('09:30', '2026-11-25'), true));
        $this->assertFalse(Schedule::matches($weekly, $this->at('09:30', '2026-11-24'), true));
        $this->assertFalse(Schedule::matches(['repeat' => 'monthly', 'time' => '09:30'], $this->at('09:30'), true));
    }

    public function test_morning_brief_goes_to_active_users_unless_turned_off_or_paused(): void
    {
        $rows = [
            $this->row(1, 2, Routines::MORNING_BRIEF, false),
            $this->row(2, 3, Routines::PAUSE, false),
            $this->row(3, 4, Routines::PAUSE, true),
        ];
        $items = Schedule::candidates($this->at('09:00'), true, $rows, fn() => [1, 2, 3, 4]);
        $this->assertSame([
            ['userid' => 1, 'key' => Routines::MORNING_BRIEF, 'trigger_id' => 0],
            ['userid' => 4, 'key' => Routines::MORNING_BRIEF, 'trigger_id' => 0],
        ], $items);

        $this->assertSame([], Schedule::candidates($this->at('09:00'), false, $rows, fn() => [1, 2, 3, 4]));
    }

    public function test_default_off_builtins_only_for_those_who_turned_them_on(): void
    {
        $rows = [
            $this->row(1, 5, Routines::DAY_WRAP, true),
            $this->row(2, 6, Routines::DAY_WRAP, false),
            $this->row(3, 7, Routines::WEEKLY_DRAFT, true),
        ];
        $asked = 0;
        $active = function () use (&$asked) {
            $asked++;
            return [5, 6, 7, 8];
        };
        $items = Schedule::candidates($this->at('18:00'), true, $rows, $active);
        $this->assertSame([['userid' => 5, 'key' => Routines::DAY_WRAP, 'trigger_id' => 0]], $items);
        // 只有默认开的项到点时才查活跃成员
        $this->assertSame(0, $asked);

        $friday = Schedule::candidates($this->at('17:00', '2026-11-27'), true, $rows, $active);
        $this->assertSame([['userid' => 7, 'key' => Routines::WEEKLY_DRAFT, 'trigger_id' => 0]], $friday);
    }

    public function test_custom_items_follow_own_schedule_and_pause(): void
    {
        $schedule = ['repeat' => 'daily', 'days' => [], 'time' => '08:15'];
        $rows = [
            $this->row(11, 1, Routines::CUSTOM, true, $schedule),
            $this->row(12, 2, Routines::CUSTOM, false, $schedule),
            $this->row(13, 3, Routines::CUSTOM, true, $schedule),
            $this->row(14, 3, Routines::PAUSE, false),
            $this->row(15, 4, Routines::CUSTOM, true, ['repeat' => 'daily', 'days' => [], 'time' => '08:16']),
        ];
        $items = Schedule::candidates($this->at('08:15'), false, $rows, fn() => []);
        $this->assertSame([['userid' => 1, 'key' => Routines::CUSTOM, 'trigger_id' => 11]], $items);
    }

    public function test_daily_limit_counts_only_runs_that_called_ai(): void
    {
        $userid = 990000001;
        $limit = Routines::setting()['daily_limit'];
        $now = Carbon::now();
        $insert = function (int $count, string $runId, Carbon $createdAt) use ($userid, $now) {
            for ($i = 0; $i < $count; $i++) {
                AiTriggerRun::insert([
                    'userid' => $userid,
                    'key' => Routines::CUSTOM,
                    'trigger_id' => $i + 1,
                    'slot' => $createdAt->copy()->subMinutes($i + 1)->toDateTimeString(),
                    'status' => AiTriggerRun::SENT,
                    'reason' => '',
                    'run_id' => $runId === '' ? '' : "$runId-$i",
                    'created_at' => $createdAt,
                    'updated_at' => $now,
                ]);
            }
        };

        $insert($limit - 1, 'r', $now);
        $insert(3, '', $now->copy()->addSecond());
        $insert(3, 'y', Carbon::yesterday()->setTime(12, 0));
        $this->assertFalse(Dispatcher::limitReached($userid));

        $insert(1, 'last', $now->copy()->addSeconds(2));
        $this->assertTrue(Dispatcher::limitReached($userid));
    }

    public function test_brief_fallback_lists_items_without_markdown_marks(): void
    {
        $facts = [
            'tasks' => [],
            'mentions' => [],
            'todos' => [['dialog' => '全体成员', 'from' => '贾晓', 'text' => "请**今天**完成\n见 [链接] `#3`"]],
            'held' => [],
            'focus' => ['goals' => [], 'set_goals' => false],
            'counts' => ['tasks' => 0, 'overdue' => 0, 'mentions' => 0, 'todos' => 1],
        ];
        $text = Compose::briefFallback($facts, 'zh');
        $this->assertStringContainsString('- 全体成员 · 贾晓：请今天完成 见 ［链接］ ＃3', $text);
    }

    public function test_headline_is_first_plain_line(): void
    {
        $this->assertSame('先处理 2 个逾期任务', Compose::headline("\n\n**先处理 2 个逾期任务**\n\n#### 今天到期"));
        $this->assertSame('今天到期', Compose::headline("---\n#### 今天到期\n- a"));
        $this->assertSame('第一项', Compose::headline("> - 1. `第一项`"));
        $this->assertSame('', Compose::headline("  \n---\n"));
        $this->assertSame(str_repeat('长', 80) . '…', Compose::headline(str_repeat('长', 90)));

        // 链接、嵌套方括号、括号 URL 与说明、残缺链接
        $this->assertSame(
            '今天最该先做：建议放开部门群组的自定义头像权限（或直接关闭它） — 它已在 📚 DooTask 里挂了 144 天',
            Compose::headline('今天最该先做：[建议放开部门群组的自定义头像权限](dootask://task/36469/0)（或直接关闭它） — 它已在 📚 DooTask 里挂了 144 天')
        );
        $this->assertSame(
            '[紧急] 先看 [+1] 登录问题 和 接口文档',
            Compose::headline('[紧急] 先看 [[+1] 登录问题](dootask://task/1/0) 和 [接口文档](https://example.com/a_(1) "标题")')
        );
        $this->assertSame(
            '今天最该先做：建议放开部门群组的自定义头像权限…',
            Compose::headline('今天最该先做：[建议放开部门群组的自定义头像权限](dootask://task/364…')
        );

        // 图片、删除线、斜体、任务列表、代码块、推理块、HTML 标签、转义与普通符号保留
        $this->assertSame(
            '旧 重要任务：检查 api_token，预计 3~5 天（2 * 3 = 6）',
            Compose::headline("- [ ] ![icon](https://a/b.png) ~~旧~~ *重要任务*：检查 `api_token`，预计 3~5 天（2 * 3 = 6）")
        );
        $this->assertSame(
            '真正的第一行 [BUG]',
            Compose::headline(":::reasoning\n内部思考\n:::\n```md\ncode\n```\n<b>真正的第一行</b> \\[BUG\\]")
        );
    }

    public function test_resolve_headline_cleans_legacy_and_recovers_from_message(): void
    {
        $body = '今天最该先做：[建议放开部门群组的自定义头像权限](dootask://task/36469/0)（或直接关闭它） — 它已在 📚 DooTask 里挂了 144 天';
        $legacyStored = '今天最该先做：[建议放开部门群组的自定义头像权限](dootask://task/36469/0)（或直接关闭它） — 它已在 📚 DooTask 里挂了 14…';
        $msg = WebSocketDialogMsg::createInstance();
        $msg->setRawAttributes(['dialog_id' => 1, 'type' => 'text', 'msg' => json_encode(['type' => 'md', 'text' => $body], JSON_UNESCAPED_UNICODE)], true);

        // 未降级且原要点含 Markdown：从原消息重新提取完整纯文本，避免被旧 URL 提前截断
        $this->assertSame(
            '今天最该先做：建议放开部门群组的自定义头像权限（或直接关闭它） — 它已在 📚 DooTask 里挂了 144 天',
            Compose::resolveHeadline($legacyStored, $msg, false)
        );
        // 降级或无消息时：仅对历史要点做兜底清洗
        $this->assertSame(
            '今天最该先做：建议放开部门群组的自定义头像权限（或直接关闭它） — 它已在 📚 DooTask 里挂了 14…',
            Compose::resolveHeadline($legacyStored, $msg, true)
        );
        $this->assertSame(
            '今天最该先做：建议放开部门群组的自定义头像权限…',
            Compose::resolveHeadline('今天最该先做：[建议放开部门群组的自定义头像权限](dootask://task/36…', null, false)
        );
    }

    public function test_followup_runs_on_workdays_at_ten_and_four_for_those_who_turned_it_on(): void
    {
        $rows = [$this->row(1, 5, Routines::FOLLOWUP, true), $this->row(2, 6, Routines::FOLLOWUP, false)];
        $expected = [['userid' => 5, 'key' => Routines::FOLLOWUP, 'trigger_id' => 0]];
        $this->assertSame($expected, Schedule::candidates($this->at('10:00'), true, $rows, fn() => []));
        $this->assertSame($expected, Schedule::candidates($this->at('16:00'), true, $rows, fn() => []));
        $this->assertSame([], Schedule::candidates($this->at('13:00'), true, $rows, fn() => []));
        $this->assertSame([], Schedule::candidates($this->at('10:00'), false, $rows, fn() => []));
    }

    public function test_five_messages_a_day_except_morning_brief(): void
    {
        $userid = 990000002;
        $now = Carbon::now();
        for ($i = 0; $i < Dispatcher::MESSAGE_LIMIT; $i++) {
            AiTriggerRun::insert([
                'userid' => $userid, 'key' => Routines::CUSTOM, 'trigger_id' => $i + 1,
                'slot' => $now->copy()->subMinutes($i + 1)->toDateTimeString(),
                'status' => $i === 0 ? AiTriggerRun::EMPTY : AiTriggerRun::SENT,
                'reason' => '', 'run_id' => '', 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        $run = fn(string $key) => AiTriggerRun::createInstance(['userid' => $userid, 'key' => $key]);
        $this->assertFalse(Dispatcher::messagesFull($run(Routines::FOLLOWUP)));

        AiTriggerRun::whereUserid($userid)->update(['status' => AiTriggerRun::SENT]);
        $this->assertTrue(Dispatcher::messagesFull($run(Routines::FOLLOWUP)));
        $this->assertTrue(Dispatcher::messagesFull($run(Routines::CUSTOM)));
        $this->assertFalse(Dispatcher::messagesFull($run(Routines::MORNING_BRIEF)));
    }

    public function test_followup_picks_idle_tasks_i_assigned_to_others(): void
    {
        $me = User::whereBot(0)->orderBy('userid')->first();
        $other = User::whereBot(0)->where('userid', '!=', $me->userid)->orderBy('userid')->first();
        $now = Carbon::now()->startOfMinute();
        $stale = $now->copy()->subHours(72);
        $task = function (string $name, Carbon $endAt, int $owner, int $dialogId = 0) use ($me, $stale) {
            $id = ProjectTask::insertGetId([
                'project_id' => 0, 'column_id' => 0, 'dialog_id' => $dialogId, 'name' => $name, 'userid' => $me->userid,
                'start_at' => $endAt->copy()->subDays(3), 'end_at' => $endAt, 'created_at' => $stale, 'updated_at' => $stale,
            ]);
            ProjectTaskUser::insert(['project_id' => 0, 'task_id' => $id, 'task_pid' => $id, 'userid' => $owner, 'owner' => 1, 'created_at' => $stale, 'updated_at' => $stale]);
            return $id;
        };
        $dueTomorrow = $task('明天到期', $now->copy()->addHours(20), $other->userid);
        $overdue = $task('已逾期', $now->copy()->subDays(2), $other->userid);
        $task('后天才到期', $now->copy()->addDays(2), $other->userid);
        $task('我自己负责', $now->copy()->addHours(20), $me->userid);
        $ignored = $task('点过不用管', $now->copy()->addHours(20), $other->userid);
        AiFollowupIgnore::insert(['userid' => $me->userid, 'task_id' => $ignored, 'created_at' => $now, 'updated_at' => $now]);
        $dialogId = 990000003;
        $task('负责人刚回复', $now->copy()->addHours(20), $other->userid, $dialogId);
        WebSocketDialogMsg::insert(['dialog_id' => $dialogId, 'userid' => $other->userid, 'type' => 'text', 'msg' => '{}', 'created_at' => $now->copy()->subHour(), 'updated_at' => $now->copy()->subHour()]);

        $ids = array_column(Facts::followup($me, $now)['tasks'], 'id');
        $this->assertContains($dueTomorrow, $ids);
        $this->assertContains($overdue, $ids);
        $this->assertSame(2, count(array_intersect($ids, [$dueTomorrow, $overdue])));
        $found = array_values(array_filter(Facts::followup($me, $now)['tasks'], fn($row) => $row['id'] === $dueTomorrow))[0];
        $this->assertSame([['userid' => intval($other->userid), 'nickname' => (string)$other->nickname]], $found['owners']);
        $this->assertFalse($found['overdue']);
        foreach (['后天才到期', '我自己负责', '点过不用管', '负责人刚回复'] as $name) {
            $this->assertNotContains($name, array_column(Facts::followup($me, $now)['tasks'], 'name'));
        }

        // 今天已跟进过的不再出现
        AiTriggerRun::insert([
            'userid' => $me->userid, 'key' => Routines::FOLLOWUP, 'trigger_id' => 0, 'slot' => $now->copy()->subMinutes(5),
            'status' => AiTriggerRun::SENT, 'reason' => '', 'run_id' => 'x', 'summary' => json_encode(['tasks' => [$dueTomorrow]]),
            'created_at' => $now, 'updated_at' => $now,
        ]);
        $this->assertNotContains($dueTomorrow, array_column(Facts::followup($me, $now)['tasks'], 'id'));
    }

    public function test_followup_card_reminds_owners_and_brief_mentions_held(): void
    {
        $task = ['id' => 7, 'name' => '接口联调', 'project' => 'A', 'start_at' => '2026-11-20 09:00', 'end_at' => '2026-11-24 18:00',
            'overdue' => false, 'owners' => [['userid' => 3, 'nickname' => '张三']], 'last_active' => '2026-11-20 10:00'];
        [$card] = Compose::followupCards(['tasks' => [$task]], 'zh');
        $this->assertSame('followup-7', $card['id']);
        $this->assertSame('followup', $card['card']);
        $this->assertStringStartsWith('@张三 「接口联调」将在 2026-11-24 18:00 到期', $card['data']['remind']);

        $facts = [
            'tasks' => [], 'mentions' => [], 'todos' => [], 'held' => ['跟进我派出的事', '周会提醒'],
            'focus' => ['goals' => [], 'set_goals' => false],
            'counts' => ['tasks' => 0, 'overdue' => 0, 'mentions' => 0, 'todos' => 0],
        ];
        $this->assertFalse(Facts::briefEmpty($facts));
        $this->assertStringContainsString('上次简报后有2条主动消息因超过每天5条的上限没有发：跟进我派出的事、周会提醒', Compose::briefFallback($facts, 'zh'));
    }
}
