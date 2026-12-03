<?php

namespace App\Module\AiProject;

use App\Exceptions\ApiException;
use App\Models\AiProjectEmployee;
use App\Models\AiTriggerRun;
use App\Models\Project;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\AiEmployee\EmployeeModel;
use App\Module\AiEmployee\EmployeeService;
use App\Module\AiEmployee\Usage;
use App\Module\AiProactive\Compose;
use App\Module\AiProactive\Dispatcher;
use App\Module\AiProactive\Schedule;
use App\Module\Apps;
use App\Module\Base;
use App\Module\Doo;
use Carbon\Carbon;

/**
 * 项目职责的编排：项目周报、风险巡检、群里有问必答（新任务补全见 AiTaskLoopTask）
 *
 * 调度、投递、对账复用 AiProactive\Dispatcher，记录 project_id > 0 的由这里处理。
 * 周报、巡检用开启人的身份，有问必答用提问人的身份；都不占成员的每人每天上限。
 */
class ProjectDuty
{
    public const WEEKLY = 'project_weekly';
    public const RISK = 'project_risk';
    public const ANSWER = 'project_answer';

    /** 记录的 key → 职责开关 */
    public const DUTY = [
        self::WEEKLY => ProjectEmployees::WEEKLY_REPORT,
        self::RISK => ProjectEmployees::RISK_CHECK,
        self::ANSWER => ProjectEmployees::ANSWER,
    ];

    private const SCHEDULES = [
        self::WEEKLY => ['repeat' => 'weekly', 'days' => [1], 'time' => '09:00'],
        self::RISK => ['repeat' => 'workday', 'days' => [], 'time' => '09:30'],
    ];

    /** 有问必答：问题发出多久没人回才答、每个项目群每天最多几条 */
    public const ANSWER_DELAY_MINUTES = 10;
    public const ANSWER_DAILY = 10;

    private const TOKEN_HOURS = 1;

    /**
     * 某个时刻到点的项目职责；有问必答的 slot 是问题发出后第 ANSWER_DELAY_MINUTES 分钟
     *
     * @return array<int, array{project_id: int, userid: int, key: string, trigger_id: int}>
     */
    public static function candidates(Carbon $slot, bool $workday): array
    {
        $items = [];
        foreach (AiProjectEmployee::get() as $row) {
            foreach (self::SCHEDULES as $key => $schedule) {
                if (!empty($row->duties[self::DUTY[$key]]) && Schedule::matches($schedule, $slot, $workday)
                    && ProjectEmployees::context($row->project_id, self::DUTY[$key])) {
                    $items[] = ['project_id' => $row->project_id, 'userid' => $row->userid, 'key' => $key, 'trigger_id' => 0];
                }
            }
            if (empty($row->duties[ProjectEmployees::ANSWER])) {
                continue;
            }
            $dialogId = intval(Project::whereId($row->project_id)->value('dialog_id'));
            $from = $slot->copy()->subMinutes(self::ANSWER_DELAY_MINUTES);
            $questions = $dialogId
                ? ProjectFacts::questions($dialogId, $from, $from->copy()->addMinute())->filter(fn($msg) => ProjectFacts::unanswered($msg))
                : collect();
            if ($questions->isNotEmpty() && ProjectEmployees::context($row->project_id, ProjectEmployees::ANSWER)) {
                foreach ($questions as $msg) {
                    $items[] = ['project_id' => $row->project_id, 'userid' => intval($msg->userid), 'key' => self::ANSWER, 'trigger_id' => $msg->id];
                }
            }
        }
        return $items;
    }

    /**
     * 开始运行：复查、取数，没事就不叫 AI
     */
    public static function start(AiTriggerRun $run): void
    {
        $context = self::context($run);
        if (!$context) {
            Dispatcher::finish($run, AiTriggerRun::SKIPPED, '已关闭或不可用');
            return;
        }
        $now = Carbon::now();
        if ($run->key === self::WEEKLY) {
            $facts = ProjectFacts::weekly($context['project'], $now);
            if (ProjectFacts::weeklyEmpty($facts)) {
                Dispatcher::finish($run, AiTriggerRun::EMPTY, '这一周项目没有动静', ['counts' => $facts['counts']]);
                return;
            }
        } elseif ($run->key === self::RISK) {
            $facts = ProjectFacts::risk($context['project'], $now);
            if (!$facts['tasks']) {
                Dispatcher::finish($run, AiTriggerRun::EMPTY, '没有发现风险');
                return;
            }
        } else {
            if (self::answeredToday($run) >= self::ANSWER_DAILY) {
                Dispatcher::finish($run, AiTriggerRun::SKIPPED, '今天的回答次数已用完');
                return;
            }
            $facts = ProjectFacts::answer($context['project'], $context['question']);
        }
        $context['facts'] = $facts;

        if (!Apps::isInstalled('ai')) {
            self::fallback($run, $context, '应用「AI Assistant」未安装');
            return;
        }
        $model = EmployeeModel::resolve($context['employee']->model, EmployeeService::modelSetting());
        if (!$model) {
            self::fallback($run, $context, '没有可用的模型，请联系管理员');
            return;
        }
        try {
            $created = AgentClient::createRun(self::payload($run, $context, $model));
        } catch (ApiException $e) {
            self::fallback($run, $context, $e->getMessage());
            return;
        }
        $run->updateInstance(['run_id' => (string)$created['run_id']]);
        $run->save();
    }

    /**
     * 插件回调（Dispatcher::complete 已加锁、核对过 run_id、处理过 NOTHING）
     */
    public static function complete(AiTriggerRun $run, string $status, string $text, array $result): void
    {
        $context = self::context($run);
        if (!$context) {
            Dispatcher::finish($run, AiTriggerRun::SKIPPED, '已关闭或不可用');
            return;
        }
        if ($status === 'done' && $text !== '') {
            self::deliver($run, $context, $text, false);
            return;
        }
        self::fallback($run, $context, (string)($result['error'] ?? '') ?: '运行失败');
    }

    /**
     * 复查：项目和员工可用；周报、巡检用开启人，有问必答用提问人（还在项目里、问题还没人回）
     *
     * @return array{project: Project, employee: \App\Models\AiEmployee, bot: User, user: User, question: WebSocketDialogMsg|null}|null
     */
    private static function context(AiTriggerRun $run): ?array
    {
        $context = isset(self::DUTY[$run->key]) ? ProjectEmployees::context(intval($run->project_id), self::DUTY[$run->key]) : null;
        if (!$context) {
            return null;
        }
        $question = null;
        if ($run->key === self::ANSWER) {
            $question = WebSocketDialogMsg::whereId($run->trigger_id)->whereDialogId($context['project']->dialog_id)->first();
            $user = User::whereUserid($run->userid)->whereBot(0)->whereNull('disable_at')->first();
            if (!$question || !$user || !ProjectFacts::unanswered($question)
                || !ProjectUser::whereProjectId($run->project_id)->whereUserid($run->userid)->exists()) {
                return null;
            }
        } else {
            $user = $context['enabler'];
        }
        return [
            'project' => $context['project'],
            'employee' => $context['employee'],
            'bot' => $context['bot'],
            'user' => $user,
            'question' => $question,
        ];
    }

    private static function payload(AiTriggerRun $run, array $context, array $model): array
    {
        /** @var User $user */
        $user = $context['user'];
        $bot = $context['bot'];
        $employee = $context['employee'];
        $locale = (string)$user->lang;
        return [
            'thread_id' => "project:{$run->project_id}:{$run->id}",
            'reset' => true,
            'kind' => 'proactive',
            'model' => AgentService::modelConfig($model['type'], $model['name']),
            'user' => [
                'userid' => $user->userid,
                'token' => User::generateTokenNoDevice($user, now()->addHours(self::TOKEN_HOURS)),
                'nickname' => $user->nickname,
                'department' => $user->getDepartmentName(),
                'lang' => $user->lang,
            ],
            'employee' => [
                'userid' => $bot->userid,
                'name' => $bot->nickname,
                'preset' => (string)$employee->preset,
                'skills' => $employee->skills,
                'instructions' => (string)$employee->instructions,
            ],
            'proactive' => [
                'key' => $run->key,
                'title' => (string)$context['project']->name,
                'project_id' => $run->project_id,
                'prompt' => '',
                'facts' => $context['facts'],
                'now' => Carbon::now()->format('Y-m-d H:i l'),
            ],
            'input' => ['text' => '', 'images' => []],
            'locale' => !$locale || str_contains(strtolower($locale), 'zh') ? 'zh' : 'en',
            'callback' => [
                'url' => AgentService::CALLBACK_URL,
                'meta' => ['type' => 'proactive', 'run' => $run->id, 'feature' => Usage::PROJECT, 'employee' => $bot->userid, 'initiator' => $user->userid],
            ],
        ];
    }

    /**
     * AI 不可用：周报、巡检套固定模板照发，有问必答跳过
     */
    private static function fallback(AiTriggerRun $run, array $context, string $reason): void
    {
        if ($run->key === self::ANSWER) {
            Dispatcher::finish($run, AiTriggerRun::SKIPPED, $reason);
            return;
        }
        $run->reason = mb_substr($reason, 0, 255);
        self::deliver($run, $context, null, true);
    }

    /**
     * 发到项目群；有问必答引用原问题
     *
     * @param string|null $text AI 写的正文；降级时为 null
     */
    private static function deliver(AiTriggerRun $run, array $context, ?string $text, bool $degraded): void
    {
        $project = $context['project'];
        $lang = (string)$context['user']->lang;
        $facts = $context['facts'] ?? match ($run->key) {
            self::WEEKLY => ProjectFacts::weekly($project, Carbon::now()),
            self::RISK => ProjectFacts::risk($project, Carbon::now()),
            default => null,
        };
        $parts = [];
        $summary = [];
        $action = null;
        if ($run->key === self::WEEKLY) {
            $body = $text ?? ProjectCompose::weeklyFallback($facts, $lang);
            $summary = ['headline' => Compose::headline($body), 'counts' => $facts['counts']];
        } elseif ($run->key === self::RISK) {
            if (!$facts['tasks']) {
                Dispatcher::finish($run, AiTriggerRun::EMPTY, '没有发现风险');
                return;
            }
            $body = $text ?? ProjectCompose::riskFallback($facts, $lang);
            $parts = ProjectCompose::riskCards($facts, $lang);
            $summary = ['headline' => Compose::headline($body), 'tasks' => array_column($facts['tasks'], 'id')];
        } else {
            $body = (string)$text;
            $action = 'reply-' . $context['question']->id;
            $summary = ['headline' => Compose::headline($body)];
        }
        if ($degraded) {
            $body = '> ' . Doo::translate('AI 暂不可用，以下按固定格式整理。', $lang) . "\n\n" . $body;
        }
        array_unshift($parts, ['type' => 'text', 'id' => 'body', 'text' => $body]);

        $data = [
            'type' => 'md',
            'text' => $body,
            'ai' => [
                'initiator' => intval($context['user']->userid),
                'project_id' => intval($project->id),
                'status' => 'done',
                'run_id' => $run->run_id,
                'parts' => $parts,
                'error' => '',
                'proactive' => [
                    'key' => $run->key,
                    'trigger_id' => $run->trigger_id,
                    'run_id' => $run->id,
                    'title' => '',
                ],
            ],
        ];
        $result = WebSocketDialogMsg::sendMsg($action, $project->dialog_id, 'text', $data, $context['bot']->userid, false, false, false);
        if (Base::isError($result)) {
            Dispatcher::finish($run, AiTriggerRun::FAILED, (string)$result['msg']);
            return;
        }
        $run->updateInstance(['msg_id' => $result['data']->id, 'degraded' => $degraded ? 1 : 0]);
        Dispatcher::finish($run, AiTriggerRun::SENT, $degraded ? $run->reason : '', $summary);
    }

    private static function answeredToday(AiTriggerRun $run): int
    {
        return AiTriggerRun::whereProjectId($run->project_id)
            ->where('key', self::ANSWER)
            ->whereStatus(AiTriggerRun::SENT)
            ->where('created_at', '>=', Carbon::today())
            ->count();
    }
}
