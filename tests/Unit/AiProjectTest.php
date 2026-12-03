<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Models\AiTriggerRun;
use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use App\Module\AiAgent\CardService;
use App\Module\AiProactive\Dispatcher;
use App\Module\AiProactive\Routines;
use App\Module\AiProject\ProjectCompose;
use App\Module\AiProject\ProjectDuty;
use App\Module\AiProject\ProjectEmployees;
use App\Module\AiProject\ProjectFacts;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class AiProjectTest extends TestCase
{
    use DatabaseTransactions;

    private const PROJECT = 990000101;
    private const DIALOG = 990000102;

    private function project(): Project
    {
        return (new Project())->forceFill(['id' => self::PROJECT, 'name' => '测试项目', 'dialog_id' => self::DIALOG]);
    }

    private function task(string $name, array $fields = [], ?int $owner = null): int
    {
        $stale = Carbon::now()->subDays(10);
        $id = ProjectTask::insertGetId($fields + [
            'project_id' => self::PROJECT, 'column_id' => 0, 'dialog_id' => 0, 'name' => $name, 'userid' => 1,
            'visibility' => 1, 'created_at' => $stale, 'updated_at' => $stale,
        ]);
        if ($owner) {
            ProjectTaskUser::insert(['project_id' => self::PROJECT, 'task_id' => $id, 'task_pid' => $id, 'userid' => $owner, 'owner' => 1, 'created_at' => $stale, 'updated_at' => $stale]);
        }
        return $id;
    }

    private function message(int $userid, string $html, array $fields = []): WebSocketDialogMsg
    {
        $id = WebSocketDialogMsg::insertGetId($fields + [
            'dialog_id' => self::DIALOG, 'userid' => $userid, 'type' => 'text', 'bot' => 0, 'reply_id' => 0, 'forward_id' => 0,
            'msg' => json_encode(['type' => 'html', 'text' => $html], JSON_UNESCAPED_UNICODE),
            'created_at' => Carbon::now()->subMinutes(10), 'updated_at' => Carbon::now()->subMinutes(10),
        ]);
        return WebSocketDialogMsg::find($id);
    }

    public function test_question_detection(): void
    {
        foreach (['这个接口谁负责的？', '测试环境怎么登录', '明天的评审还开吗', 'How do I deploy this', '发布流程是不是改了'] as $text) {
            $this->assertTrue(ProjectFacts::isQuestion($text), $text);
        }
        foreach (['好的？', '收到，马上处理', '今天下午发版。', '辛苦了大家'] as $text) {
            $this->assertFalse(ProjectFacts::isQuestion($text), $text);
        }
    }

    public function test_duties_fill_defaults(): void
    {
        $this->assertSame(
            ['weekly_report' => true, 'risk_check' => false, 'task_complete' => true, 'answer' => false],
            ProjectEmployees::duties(['risk_check' => 0, 'unknown' => true])
        );
        $this->assertSame(ProjectEmployees::DUTIES, ProjectEmployees::duties(null));
    }

    public function test_risk_orders_overdue_unowned_idle_and_skips_shown(): void
    {
        $owner = intval(User::whereBot(0)->orderBy('userid')->value('userid'));
        $now = Carbon::now()->startOfMinute();
        $overdue = $this->task('已逾期', ['end_at' => $now->copy()->subDay()], $owner);
        $unowned = $this->task('没负责人');
        $idle = $this->task('没动静', ['end_at' => $now->copy()->addDays(3)], $owner);
        $this->task('刚建的没负责人', ['created_at' => $now->copy()->subHours(2), 'updated_at' => $now->copy()->subHours(2)]);
        $this->task('最近改过', ['updated_at' => $now->copy()->subDay()], $owner);
        $this->task('已完成', ['end_at' => $now->copy()->subDay(), 'complete_at' => $now->copy()->subDays(2)], $owner);
        $this->task('仅任务人员可见', ['end_at' => $now->copy()->subDay(), 'visibility' => 2], $owner);
        $this->task('子任务', ['end_at' => $now->copy()->subDay(), 'parent_id' => $overdue], $owner);

        $tasks = ProjectFacts::risk($this->project(), $now)['tasks'];
        $this->assertSame([$overdue, $unowned, $idle], array_column($tasks, 'id'));
        $this->assertSame(['overdue', 'unowned', 'idle'], array_column($tasks, 'kind'));

        AiTriggerRun::insert([
            'project_id' => self::PROJECT, 'userid' => $owner, 'key' => ProjectDuty::RISK, 'trigger_id' => 0,
            'slot' => $now->copy()->subDay(), 'status' => AiTriggerRun::SENT, 'reason' => '', 'run_id' => 'x',
            'summary' => json_encode(['tasks' => [$overdue]]), 'created_at' => $now->copy()->subDay(), 'updated_at' => $now,
        ]);
        $this->assertSame([$unowned, $idle], array_column(ProjectFacts::risk($this->project(), $now)['tasks'], 'id'));
    }

    public function test_weekly_counts_and_quiet_week(): void
    {
        $now = Carbon::now()->startOfMinute();
        $this->assertTrue(ProjectFacts::weeklyEmpty(ProjectFacts::weekly($this->project(), $now)));

        $this->task('上周完成', ['complete_at' => $now->copy()->subDays(2), 'updated_at' => $now->copy()->subDays(2)]);
        $this->task('下周到期', ['end_at' => $now->copy()->addDays(3)]);
        $facts = ProjectFacts::weekly($this->project(), $now);
        $this->assertFalse(ProjectFacts::weeklyEmpty($facts));
        $this->assertSame(1, $facts['counts']['done']);
        $this->assertSame(1, $facts['counts']['upcoming']);
        $this->assertSame(1, $facts['counts']['unowned']);
        $this->assertStringContainsString('过去一周完成1个任务', ProjectCompose::weeklyFallback($facts, 'zh'));
    }

    public function test_questions_skip_mentions_bots_replies_and_answered(): void
    {
        $users = User::whereBot(0)->orderBy('userid')->take(2)->pluck('userid')->map('intval')->all();
        $asked = $this->message($users[0], '<p>测试环境的账号在哪里拿？</p>');
        $this->message($users[0], '<p><span class="mention user" data-id="9">@某人</span> 这个怎么处理？</p>');
        $this->message($users[0], '<p>这个接口谁负责的？</p>', ['bot' => 1]);
        $this->message($users[0], '<p>这个接口谁负责的？</p>', ['reply_id' => 1]);
        $this->message($users[0], '<p>收到</p>');

        $from = Carbon::now()->subMinutes(11);
        $ids = ProjectFacts::questions(self::DIALOG, $from, Carbon::now())->pluck('id')->all();
        $this->assertSame([$asked->id], $ids);
        $this->assertTrue(ProjectFacts::unanswered($asked));

        $this->message($users[0], '<p>补充一下</p>', ['created_at' => Carbon::now(), 'updated_at' => Carbon::now()]);
        $this->assertTrue(ProjectFacts::unanswered($asked), '提问人自己补充不算有人回');
        $this->message($users[1], '<p>找运维</p>', ['created_at' => Carbon::now(), 'updated_at' => Carbon::now()]);
        $this->assertFalse(ProjectFacts::unanswered($asked));
    }

    public function test_personal_counters_ignore_project_runs(): void
    {
        $userid = 990000103;
        $now = Carbon::now();
        for ($i = 0; $i < 20; $i++) {
            AiTriggerRun::insert([
                'project_id' => self::PROJECT, 'userid' => $userid, 'key' => ProjectDuty::ANSWER, 'trigger_id' => $i + 1,
                'slot' => $now->copy()->subMinutes($i + 1), 'status' => AiTriggerRun::SENT, 'reason' => '', 'run_id' => 'r' . $i,
                'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        $this->assertFalse(Dispatcher::limitReached($userid));
        $this->assertFalse(Dispatcher::messagesFull(AiTriggerRun::createInstance(['userid' => $userid, 'key' => Routines::FOLLOWUP])));
    }

    public function test_risk_card_is_for_project_members_and_checks_the_result(): void
    {
        $users = User::whereBot(0)->orderBy('userid')->take(2)->pluck('userid')->map('intval')->all();
        [$member, $outsider] = $users;
        ProjectUser::insert(['project_id' => self::PROJECT, 'userid' => $member, 'owner' => 0, 'created_at' => Carbon::now(), 'updated_at' => Carbon::now()]);
        $taskId = $this->task('没负责人');
        $cards = ProjectCompose::riskCards(['tasks' => [[
            'id' => $taskId, 'name' => '没负责人', 'kind' => 'unowned', 'end_at' => '', 'owners' => [], 'last_active' => '',
        ]]], 'zh');
        $this->assertSame('', $cards[0]['data']['remind']);
        $msg = $this->message(-1, '', ['msg' => json_encode(['type' => 'md', 'text' => 'x', 'ai' => [
            'initiator' => $outsider, 'project_id' => self::PROJECT, 'parts' => $cards,
        ]], JSON_UNESCAPED_UNICODE)]);

        $card = $cards[0]['id'];
        $this->assertThrows(fn() => CardService::action($outsider, 0, $msg->id, $card, 'risk_claim', []), ApiException::class, '仅项目成员可以操作');
        $this->assertThrows(fn() => CardService::action($member, 0, $msg->id, $card, 'risk_delay', []), ApiException::class, '参数错误');
        $this->assertThrows(fn() => CardService::action($member, 0, $msg->id, $card, 'risk_claim', []), ApiException::class, '还不是任务负责人');

        ProjectTaskUser::insert(['project_id' => self::PROJECT, 'task_id' => $taskId, 'task_pid' => $taskId, 'userid' => $member, 'owner' => 1, 'created_at' => Carbon::now(), 'updated_at' => Carbon::now()]);
        $part = CardService::action($member, 0, $msg->id, $card, 'risk_claim', []);
        $this->assertSame('claimed', $part['state']['status']);
        $this->assertSame($member, $part['state']['by']);
    }

    public function test_delay_compares_by_minute(): void
    {
        $member = intval(User::whereBot(0)->orderBy('userid')->value('userid'));
        ProjectUser::insert(['project_id' => self::PROJECT, 'userid' => $member, 'owner' => 0, 'created_at' => Carbon::now(), 'updated_at' => Carbon::now()]);
        $taskId = $this->task('已逾期', ['end_at' => '2026-11-21 15:48:37'], $member);
        $msg = $this->message(-1, '', ['msg' => json_encode(['type' => 'md', 'text' => 'x', 'ai' => [
            'initiator' => $member, 'project_id' => self::PROJECT, 'parts' => [[
                'type' => 'card', 'id' => 'risk', 'card' => 'project_risk',
                'data' => ['task_id' => $taskId, 'kind' => 'overdue', 'end_at' => '2026-11-21 15:48'],
            ]],
        ]], JSON_UNESCAPED_UNICODE)]);

        $this->assertThrows(fn() => CardService::action($member, 0, $msg->id, 'risk', 'risk_delay', []), ApiException::class, '任务时间没有变化');
        ProjectTask::whereId($taskId)->update(['end_at' => '2026-11-22 15:48:37']);
        $this->assertSame('2026-11-22 15:48', CardService::action($member, 0, $msg->id, 'risk', 'risk_delay', [])['state']['end_at']);
    }
}
