<?php

namespace App\Module\AiProactive;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\AiTrigger;
use App\Models\AiTriggerRun;
use App\Models\Report;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\AiEmployee\AssistantChat;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiEmployee\EmployeeModel;
use App\Module\AiEmployee\EmployeeService;
use App\Module\AiEmployee\Usage;
use App\Module\AiMemory\PromptContext;
use App\Module\AiProject\ProjectDuty;
use App\Module\Apps;
use App\Module\Base;
use App\Module\Doo;
use Cache;
use Carbon\Carbon;

/**
 * 投递：到点的记录 → 复查开关 → 取数 → 叫 AI（只读）→ 在 AI 助手私聊里发消息
 * 项目职责（project_id > 0）的取数和投递交给 AiProject\ProjectDuty，这里只管调度、回调和对账。
 *
 * AI 不可用时简报、汇报草稿套固定模板照发（degraded），跟进跳过，自定义项记为失败。
 * 每人每天最多发 MESSAGE_LIMIT 条，超出的记为跳过（HELD_REASON），下次晨间简报里提一句；简报本身不受限。
 */
class Dispatcher
{
    public const MESSAGE_LIMIT = 5;
    public const HELD_REASON = '今天的主动消息已满 5 条';

    /** 运行中超过这么久没有回调，去插件对账 */
    private const RECONCILE_MINUTES = 10;
    /** 插件里还显示在跑，但超过这么久也按中断处理 */
    private const STALE_MINUTES = 30;
    /** 待运行超过这么久还没被投递（进程重启），不再补发 */
    private const PENDING_MINUTES = 10;
    private const KEEP_DAYS = 30;
    private const TOKEN_HOURS = 1;

    private const NOTHING = 'NOTHING';

    /**
     * 每分钟：写入到点记录、对账、每天清一次旧记录
     *
     * @return int[] 要投递的记录 id
     */
    public static function tick(Carbon $now): array
    {
        self::reconcile($now);
        if (Cache::add('ai-proactive-cleanup:' . $now->format('Ymd'), 1, $now->copy()->addDay())) {
            AiTriggerRun::where('created_at', '<', $now->copy()->subDays(self::KEEP_DAYS))->delete();
        }
        return Schedule::queue($now);
    }

    /**
     * 跑一条记录（AiProactiveRunTask）
     */
    public static function run(int $id): void
    {
        $claimed = AiTriggerRun::whereId($id)->whereStatus(AiTriggerRun::PENDING)
            ->update(['status' => AiTriggerRun::RUNNING, 'updated_at' => Carbon::now()]);
        $run = $claimed ? AiTriggerRun::find($id) : null;
        if (!$run) {
            return;
        }
        try {
            $run->project_id > 0 ? ProjectDuty::start($run) : self::start($run);
        } catch (\Throwable $e) {
            info('[ai-proactive] run ' . $id . ': ' . $e->getMessage());
            self::finish($run, AiTriggerRun::FAILED, '运行出错');
        }
    }

    /**
     * 插件回调（AgentService::callback，meta.type = proactive；项目职责也走这里）
     */
    public static function complete(array $result, array $meta): void
    {
        $id = intval($meta['run'] ?? 0);
        $status = (string)($result['status'] ?? '');
        if (in_array($status, AgentService::RUN_ACTIVE, true)) {
            return;
        }
        $lock = Cache::lock("ai-proactive-run:{$id}", 10);
        if (!$lock->block(10)) {
            return;
        }
        try {
            $run = AiTriggerRun::whereId($id)->whereStatus(AiTriggerRun::RUNNING)->first();
            if (!$run || $run->run_id === '' || $run->run_id !== (string)($result['run_id'] ?? '')) {
                return;
            }
            if (is_array($result['usage'] ?? null)) {
                $run->updateInstance(['usage' => $result['usage']]);
            }
            $text = trim((string)($result['text'] ?? ''));
            if ($status === 'done' && (!empty($result['empty']) || $text === self::NOTHING)) {
                self::finish($run, AiTriggerRun::EMPTY, 'AI 判断没有需要说的');
                return;
            }
            if ($run->project_id > 0) {
                ProjectDuty::complete($run, $status, $text, $result);
                return;
            }
            $context = self::context($run);
            if (!$context) {
                self::finish($run, AiTriggerRun::SKIPPED, '已关闭或不可用');
                return;
            }
            if ($status === 'done' && $text !== '') {
                self::deliver($run, $context, $text, false);
                return;
            }
            self::fallback($run, $context, (string)($result['error'] ?? '') ?: '运行失败');
        } finally {
            $lock->release();
        }
    }

    // ------------------------------------------------------------------
    // 运行
    // ------------------------------------------------------------------

    /**
     * 今天调用 AI 的次数是否已到管理员设的上限（套固定模板的不算）
     */
    public static function limitReached(int $userid): bool
    {
        $used = AiTriggerRun::whereUserid($userid)->whereProjectId(0)->where('run_id', '!=', '')
            ->where('created_at', '>=', Carbon::today())->count();
        return $used >= Routines::setting()['daily_limit'];
    }

    /**
     * 今天是否已发满 MESSAGE_LIMIT 条（晨间简报不受限，但计入条数）
     */
    public static function messagesFull(AiTriggerRun $run): bool
    {
        if ($run->key === Routines::MORNING_BRIEF) {
            return false;
        }
        $sent = AiTriggerRun::whereUserid($run->userid)->whereProjectId(0)->whereStatus(AiTriggerRun::SENT)
            ->where('created_at', '>=', Carbon::today())->count();
        return $sent >= self::MESSAGE_LIMIT;
    }

    private static function start(AiTriggerRun $run): void
    {
        $context = self::context($run);
        if (!$context) {
            self::finish($run, AiTriggerRun::SKIPPED, '已关闭或不可用');
            return;
        }
        [$user, , $employee, $trigger] = $context;
        $lang = (string)$user->lang;

        // 先查数据，没事就不叫 AI
        $facts = null;
        if ($run->key === Routines::MORNING_BRIEF) {
            $facts = Facts::brief($user, Carbon::now());
            if (Facts::briefEmpty($facts)) {
                self::finish($run, AiTriggerRun::EMPTY, '今天没有需要特别注意的事', ['counts' => $facts['counts']]);
                return;
            }
        } elseif ($run->key === Routines::FOLLOWUP) {
            $facts = Facts::followup($user, Carbon::now());
            if (!$facts['tasks']) {
                self::finish($run, AiTriggerRun::EMPTY, '没有需要跟进的任务');
                return;
            }
        } elseif ($run->key !== Routines::CUSTOM) {
            $facts = Facts::report($user, self::reportType($run->key));
            if ($facts === null) {
                self::finish($run, AiTriggerRun::SKIPPED, '本期汇报已提交');
                return;
            }
            if (Facts::reportEmpty($facts)) {
                self::finish($run, AiTriggerRun::EMPTY, '本期没有任务可写');
                return;
            }
        }
        $context[] = $facts;

        if (self::messagesFull($run)) {
            self::finish($run, AiTriggerRun::SKIPPED, self::HELD_REASON);
            return;
        }
        if (self::limitReached(intval($run->userid))) {
            self::fallback($run, $context, '今天的主动消息运行次数已用完');
            return;
        }
        if (!Apps::isInstalled('ai')) {
            self::fallback($run, $context, '应用「AI Assistant」未安装');
            return;
        }
        $model = EmployeeModel::resolve($employee->model, EmployeeService::modelSetting());
        if (!$model) {
            self::fallback($run, $context, '没有可用的模型，请联系管理员');
            return;
        }
        try {
            $created = AgentClient::createRun(self::payload($run, $user, $context[1], $employee, $trigger, $facts, $model));
        } catch (ApiException $e) {
            self::fallback($run, $context, $e->getMessage());
            return;
        }
        // 先记下运行 ID 再等回调；回调先到时 complete 会因 run_id 不符而忽略，交给对账
        $run->updateInstance(['run_id' => (string)$created['run_id']]);
        $run->save();
    }

    private static function payload(AiTriggerRun $run, User $user, User $bot, AiEmployee $employee, ?AiTrigger $trigger, ?array $facts, array $model): array
    {
        $locale = (string)$user->lang;
        return PromptContext::payload(intval($user->userid)) + [
            'thread_id' => "proactive:{$user->userid}:{$run->id}",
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
                'title' => $trigger ? $trigger->title : '',
                'prompt' => $trigger ? (string)$trigger->prompt : '',
                'facts' => $facts,
                'now' => Carbon::now()->format('Y-m-d H:i l'),
            ],
            'input' => ['text' => '', 'images' => []],
            'locale' => !$locale || str_contains(strtolower($locale), 'zh') ? 'zh' : 'en',
            'callback' => [
                'url' => AgentService::CALLBACK_URL,
                'meta' => ['type' => 'proactive', 'run' => $run->id, 'feature' => Usage::PROACTIVE, 'employee' => $bot->userid, 'initiator' => $user->userid],
            ],
        ];
    }

    /**
     * 复查：管理员总开关、个人开关、账号、AI 助手的服务范围
     *
     * @return array{0: User, 1: User, 2: AiEmployee, 3: AiTrigger|null}|null
     */
    private static function context(AiTriggerRun $run): ?array
    {
        if (!Routines::setting()['enabled']) {
            return null;
        }
        $user = User::whereUserid($run->userid)->whereBot(0)->whereNull('disable_at')->first();
        if (!$user) {
            return null;
        }
        $rows = AiTrigger::whereUserid($run->userid)->whereIn('key', [Routines::PAUSE, $run->key])->get();
        if (Routines::paused($rows->firstWhere('key', Routines::PAUSE))) {
            return null;
        }
        $trigger = null;
        if ($run->key === Routines::CUSTOM) {
            $trigger = $rows->first(fn(AiTrigger $row) => $row->id === $run->trigger_id && $row->enabled);
            if (!$trigger) {
                return null;
            }
        } elseif (!isset(Routines::BUILTINS[$run->key]) || !Routines::builtinEnabled($run->key, $rows->firstWhere('key', $run->key))) {
            return null;
        }
        $employee = EmployeeService::ensureAssistant();
        $bot = $employee ? User::whereUserid($employee->userid)->first() : null;
        if (!$employee || !$bot || !EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            return null;
        }
        return [$user, $bot, $employee, $trigger];
    }

    /**
     * AI 不可用：简报、汇报草稿套固定模板照发，跟进跳过，自定义项记为失败
     */
    private static function fallback(AiTriggerRun $run, array $context, string $reason): void
    {
        if ($run->key === Routines::CUSTOM) {
            self::finish($run, AiTriggerRun::FAILED, $reason);
            return;
        }
        if ($run->key === Routines::FOLLOWUP) {
            self::finish($run, AiTriggerRun::SKIPPED, $reason);
            return;
        }
        $run->reason = mb_substr($reason, 0, 255);
        self::deliver($run, $context, null, true);
    }

    /**
     * 发到成员和 AI 助手的私聊（当前分段）
     *
     * @param string|null $text AI 写的正文；降级时为 null
     */
    private static function deliver(AiTriggerRun $run, array $context, ?string $text, bool $degraded): void
    {
        [$user, $bot, , $trigger] = $context;
        if (self::messagesFull($run)) {
            self::finish($run, AiTriggerRun::SKIPPED, self::HELD_REASON);
            return;
        }
        $facts = array_key_exists(4, $context) ? $context[4] : self::refetch($run, $user);
        if ($facts === null && in_array($run->key, [Routines::DAY_WRAP, Routines::WEEKLY_DRAFT], true)) {
            self::finish($run, AiTriggerRun::SKIPPED, '本期汇报已提交');
            return;
        }
        if ($run->key === Routines::FOLLOWUP && !$facts['tasks']) {
            self::finish($run, AiTriggerRun::EMPTY, '没有需要跟进的任务');
            return;
        }
        $lang = (string)$user->lang;
        $parts = [];
        $summary = [];
        if ($run->key === Routines::MORNING_BRIEF) {
            $body = $text ?? Compose::briefFallback($facts, $lang);
            $summary = ['headline' => Compose::headline($body), 'counts' => $facts['counts']];
            if (!AiTriggerRun::whereUserid($run->userid)->whereProjectId(0)->where('key', Routines::MORNING_BRIEF)->whereStatus(AiTriggerRun::SENT)->exists()) {
                $body .= "\n\n---\n" . Doo::translate('这是工作日早上的晨间简报。不想收到时，可以在「应用 → AI → 主动消息」里关闭。', $lang);
            }
        } elseif ($run->key === Routines::CUSTOM) {
            $body = (string)$text;
            $summary = ['headline' => Compose::headline($body)];
        } elseif ($run->key === Routines::FOLLOWUP) {
            $body = (string)$text;
            $parts = Compose::followupCards($facts, $lang);
            $summary = ['headline' => Compose::headline($body), 'tasks' => array_column($facts['tasks'], 'id')];
        } else {
            $body = $text ?? Compose::reportFallback($facts, $lang);
            $parts[] = Compose::reportCard($facts, $degraded ? '' : $body, $lang);
            $summary = ['headline' => Compose::headline($body)];
        }
        if ($degraded) {
            $body = '> ' . Doo::translate('AI 暂不可用，以下按固定格式整理。', $lang) . "\n\n" . $body;
        }
        array_unshift($parts, ['type' => 'text', 'id' => 'body', 'text' => $body]);

        $dialog = WebSocketDialog::checkUserDialog($user, $bot->userid);
        $data = [
            'type' => 'md',
            'text' => $body,
            'ai' => [
                'initiator' => intval($user->userid),
                'status' => 'done',
                'run_id' => $run->run_id,
                'parts' => $parts,
                'error' => '',
                'proactive' => [
                    'key' => $run->key,
                    'trigger_id' => $run->trigger_id,
                    'run_id' => $run->id,
                    'title' => $trigger ? $trigger->title : '',
                ],
            ],
        ];
        $result = WebSocketDialogMsg::sendMsg(null, $dialog->id, 'text', $data, $bot->userid, false, false, false);
        if (Base::isError($result)) {
            self::finish($run, AiTriggerRun::FAILED, (string)$result['msg']);
            return;
        }
        $msg = $result['data'];
        AssistantChat::pushMessage($msg, intval($user->userid));
        $run->updateInstance(['msg_id' => $msg->id, 'degraded' => $degraded ? 1 : 0]);
        self::finish($run, AiTriggerRun::SENT, $degraded ? $run->reason : '', $summary);
    }

    /**
     * 回调时重新取数（运行期间数据可能已变化，以发出时为准）
     */
    private static function refetch(AiTriggerRun $run, User $user): ?array
    {
        return match ($run->key) {
            Routines::MORNING_BRIEF => Facts::brief($user, Carbon::now()),
            Routines::DAY_WRAP, Routines::WEEKLY_DRAFT => Facts::report($user, self::reportType($run->key)),
            Routines::FOLLOWUP => Facts::followup($user, Carbon::now()),
            default => null,
        };
    }

    public static function finish(AiTriggerRun $run, string $status, string $reason = '', array $summary = []): void
    {
        $run->updateInstance([
            'status' => $status,
            'reason' => mb_substr($reason, 0, 255),
        ]);
        if ($summary) {
            $run->updateInstance(['summary' => $summary]);
        }
        $run->save();
    }

    private static function reportType(string $key): string
    {
        return $key === Routines::WEEKLY_DRAFT ? Report::WEEKLY : Report::DAILY;
    }

    // ------------------------------------------------------------------
    // 对账
    // ------------------------------------------------------------------

    private static function reconcile(Carbon $now): void
    {
        AiTriggerRun::whereStatus(AiTriggerRun::PENDING)
            ->where('created_at', '<', $now->copy()->subMinutes(self::PENDING_MINUTES))
            ->update(['status' => AiTriggerRun::SKIPPED, 'reason' => '错过了到点时间', 'updated_at' => $now]);

        $stuck = AiTriggerRun::whereStatus(AiTriggerRun::RUNNING)
            ->where('updated_at', '<', $now->copy()->subMinutes(self::RECONCILE_MINUTES))
            ->take(50)->get();
        foreach ($stuck as $run) {
            $result = null;
            if ($run->run_id !== '') {
                try {
                    $result = AgentClient::getRun($run->run_id);
                } catch (\Throwable) {
                    continue; // 插件暂时不可用，下次再对账
                }
                if ($result && in_array($result['status'] ?? '', AgentService::RUN_ACTIVE, true)) {
                    if ($run->updated_at->gt($now->copy()->subMinutes(self::STALE_MINUTES))) {
                        continue;
                    }
                    $result = null;
                }
            }
            if ($run->run_id === '') {
                // 取数或创建运行时进程中断
                self::finish($run, AiTriggerRun::FAILED, '运行中断');
                continue;
            }
            self::complete($result ?: ['status' => 'error', 'error' => '运行中断', 'run_id' => $run->run_id], ['run' => $run->id]);
        }
    }
}
