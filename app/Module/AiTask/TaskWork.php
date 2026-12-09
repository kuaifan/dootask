<?php

namespace App\Module\AiTask;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\AiTaskAssignment;
use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\ProjectTaskFile;
use App\Models\ProjectTaskUser;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiEmployee\EmployeeModel;
use App\Module\AiEmployee\EmployeeQuota;
use App\Module\AiEmployee\EmployeeService;
use App\Module\AiEmployee\Usage;
use App\Module\Apps;
use App\Module\Base;
use App\Module\ProjectField\ProjectFieldService;
use Cache;
use Carbon\Carbon;
use League\CommonMark\CommonMarkConverter;

/**
 * 员工干活：用指派人的身份运行插件（运行类型 task），把交回的产出以员工署名落到任务讨论区
 *
 * 第一轮重置线程；「再改改」和「回复后继续」沿用同一线程，员工记得之前做过什么。
 * 讨论区消息和附件都由这里发，插件只能查数据、建这个任务的子任务、调用 submit_task 交回结果。
 */
class TaskWork
{
    public const START = 'start';
    public const REVISE = 'revise';
    public const RESUME = 'resume';

    /** working 多久没有回调按超时处理 */
    private const TIMEOUT_MINUTES = 30;

    private const TOKEN_HOURS = 2;

    private const STARTED = [
        self::START => '我开始了，做完会在这里交给你。',
        self::REVISE => '收到意见，我改一版。',
        self::RESUME => '收到，我接着做。',
    ];

    /**
     * 开始一轮运行；条件不满足或插件不可用时标记失败
     *
     * @param string $text 再改改的意见，或者问题之后讨论区里的回复
     */
    public static function start(AiTaskAssignment $row, string $mode, string $text = ''): void
    {
        $task = ProjectTask::whereId($row->task_id)->first();
        if (!$task) {
            $row->delete();
            return;
        }
        $employee = AiEmployee::whereUserid($row->employee_userid)->first();
        $bot = User::whereUserid($row->employee_userid)->first();
        $user = User::whereUserid($row->userid)->whereBot(0)->whereNull('disable_at')->first();
        if (!$employee || !$bot || !EmployeeAccess::canTakeTask($employee)) {
            self::fail($row, '这个员工已停用或不能接任务');
            return;
        }
        if (!$user || !EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            self::fail($row, '指派人已停用或不在这个员工的服务范围内');
            return;
        }
        if (!Apps::isInstalled('ai')) {
            self::fail($row, '应用「AI Assistant」未安装');
            return;
        }
        $model = EmployeeModel::resolve($employee->model, EmployeeService::modelSetting());
        if (!$model) {
            self::fail($row, '没有可用的模型，请联系管理员');
            return;
        }
        try {
            $quota = EmployeeQuota::take($employee, $user, Usage::TASK);
        } catch (ApiException $e) {
            self::fail($row, $e->getMessage());
            return;
        }
        self::notice($task, $bot, self::STARTED[$mode]);
        try {
            $created = AgentClient::createRun(self::payload($row, $task, $employee, $bot, $user, $model, $mode, $text));
        } catch (ApiException $e) {
            EmployeeQuota::giveBack($quota['key']);
            self::fail($row, $e->getMessage());
            return;
        }
        $row->updateInstance([
            'status' => AiTaskAssignment::WORKING,
            'run_id' => (string)$created['run_id'],
            'error' => '',
        ]);
        $row->save();
        TaskAssignments::push($task, $row);
    }

    /**
     * 下一轮：再改改（待审阅时）或重试（没做成时）；状态原子地切到 working，重复点击只跑一次
     */
    public static function next(AiTaskAssignment $row, string $mode, string $text): void
    {
        $from = $mode === self::REVISE ? AiTaskAssignment::REVIEW : AiTaskAssignment::FAILED;
        $updated = AiTaskAssignment::whereId($row->id)->whereStatus($from)->update([
            'status' => AiTaskAssignment::WORKING,
            'round' => $row->round + 1,
            'run_id' => '',
            'error' => '',
            'updated_at' => Carbon::now(),
        ]);
        if (!$updated) {
            throw new ApiException('状态已变化，请刷新后重试');
        }
        self::start($row->refresh(), $mode, $text);
    }

    /**
     * 插件回调：done 交付文档进入待审阅，need_help 提问进入需要帮助，其他按失败处理
     */
    public static function complete(array $result, array $meta): void
    {
        $status = (string)($result['status'] ?? '');
        if (in_array($status, AgentService::RUN_ACTIVE, true)) {
            return;
        }
        $id = intval($meta['assignment'] ?? 0);
        $lock = Cache::lock("ai-task-assignment:{$id}", 30);
        if (!$lock->block(30)) {
            return;
        }
        try {
            $row = AiTaskAssignment::whereId($id)->whereStatus(AiTaskAssignment::WORKING)->first();
            if (!$row || $row->run_id === '' || $row->run_id !== (string)($result['run_id'] ?? '')) {
                return;
            }
            $task = ProjectTask::whereId($row->task_id)->first();
            if (!$task) {
                $row->delete();
                return;
            }
            if ($status !== 'done') {
                self::fail($row, (string)($result['error'] ?? '') ?: '运行失败');
                return;
            }
            $submit = is_array($result['task'] ?? null) ? $result['task'] : [];
            $message = trim((string)($submit['message'] ?? ''));
            $document = trim((string)($submit['document'] ?? ''));
            if (($submit['status'] ?? '') === 'done' && $document !== '') {
                self::deliver($row, $task, $message, (string)($submit['title'] ?? ''), $document);
                return;
            }
            // 要帮助，或没调用 submit_task 只留了一段话：都当作提问
            $question = $message !== '' ? $message : trim((string)($result['text'] ?? ''));
            if ($question === '') {
                self::fail($row, '员工没有交回产出');
                return;
            }
            self::ask($row, $task, $question);
        } finally {
            $lock->release();
        }
    }

    /**
     * 需要帮助时，讨论区里有人回话就接着做（BotReceiveMsgTask 在常规回复之前调用）
     *
     * @return bool 已接手，不再按群聊 @ 的逻辑回复
     */
    public static function onReply(WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $bot): bool
    {
        if ($dialog->group_type !== 'task') {
            return false;
        }
        $task = ProjectTask::whereDialogId($dialog->id)->first();
        $row = $task ? AiTaskAssignment::whereTaskId($task->id)
            ->whereEmployeeUserid($bot->userid)
            ->whereStatus(AiTaskAssignment::HELP)
            ->first() : null;
        if (!$row || $msg->id <= $row->question_msg_id) {
            return false;
        }
        $updated = AiTaskAssignment::whereId($row->id)->whereStatus(AiTaskAssignment::HELP)->update([
            'status' => AiTaskAssignment::WORKING,
            'run_id' => '',
            'updated_at' => Carbon::now(),
        ]);
        if (!$updated) {
            return false;
        }
        self::start($row->refresh(), self::RESUME, self::replies($row, $msg));
        return true;
    }

    /**
     * 对账：working 超过 TIMEOUT_MINUTES 没有回调的，问一次插件，还没结束就停掉按超时处理
     */
    public static function reconcile(Carbon $now): void
    {
        $stuck = AiTaskAssignment::whereStatus(AiTaskAssignment::WORKING)
            ->where('updated_at', '<', $now->copy()->subMinutes(self::TIMEOUT_MINUTES))
            ->take(50)->get();
        foreach ($stuck as $row) {
            if ($row->run_id === '') {
                self::fail($row, '运行中断');
                continue;
            }
            try {
                $result = AgentClient::getRun($row->run_id);
            } catch (\Throwable) {
                $result = null;
            }
            if ($result && !in_array($result['status'] ?? '', AgentService::RUN_ACTIVE, true)) {
                self::complete($result, ['assignment' => $row->id]);
                continue;
            }
            if ($result) {
                try {
                    AgentClient::cancel($row->run_id);
                } catch (\Throwable) {
                    // 停不掉也按超时处理，迟到的回调会因状态不符被丢弃
                }
            }
            self::fail($row, $result ? '运行超时' : '运行中断');
        }
    }

    /**
     * 没做成：记下原因、@指派人，可以重试
     */
    public static function fail(AiTaskAssignment $row, string $reason): void
    {
        $row->updateInstance([
            'status' => AiTaskAssignment::FAILED,
            'error' => mb_substr($reason, 0, 255),
        ]);
        $row->save();
        $task = ProjectTask::whereId($row->task_id)->first();
        if (!$task) {
            return;
        }
        if ($bot = User::whereUserid($row->employee_userid)->first()) {
            self::notice($task, $bot, ['content' => '没做成：(*)。可以在任务详情里重试。', 'args' => [$reason]], [$row->userid]);
        }
        TaskAssignments::push($task, $row);
    }

    /**
     * 交付：文档作为任务附件发进讨论区，再发一条说明 @负责人（没有负责人时 @指派人），进入待审阅
     */
    private static function deliver(AiTaskAssignment $row, ProjectTask $task, string $message, string $title, string $document): void
    {
        $bot = User::whereUserid($row->employee_userid)->first();
        if (!$bot || !$task->dialog_id) {
            self::fail($row, '任务讨论区不可用');
            return;
        }
        try {
            self::attach($task, $bot, self::fileName($title ?: (string)$task->name, $row->round), $document);
        } catch (\Throwable $e) {
            self::fail($row, $e instanceof ApiException ? $e->getMessage() : '产出文档保存失败');
            return;
        }
        if ($message !== '') {
            self::say($task, $bot, self::addressed(self::owners($task, $row), self::markdown($message)));
        } else {
            self::notice($task, $bot, '做完了，文档在上面，请审阅。', self::owners($task, $row));
        }
        $row->updateInstance(['status' => AiTaskAssignment::REVIEW, 'error' => '']);
        $row->save();
        TaskAssignments::push($task, $row);
    }

    /**
     * 提问：@负责人，进入需要帮助；之后讨论区有人回话就接着做
     */
    private static function ask(AiTaskAssignment $row, ProjectTask $task, string $question): void
    {
        $bot = User::whereUserid($row->employee_userid)->first();
        $msg = $bot ? self::say($task, $bot, self::addressed(self::owners($task, $row), self::markdown($question))) : null;
        if (!$msg) {
            self::fail($row, '任务讨论区不可用');
            return;
        }
        $row->updateInstance(['status' => AiTaskAssignment::HELP, 'question_msg_id' => $msg->id, 'error' => '']);
        $row->save();
        TaskAssignments::push($task, $row);
    }

    private static function payload(AiTaskAssignment $row, ProjectTask $task, AiEmployee $employee, User $bot, User $user, array $model, string $mode, string $text): array
    {
        $locale = (string)$user->lang;
        return [
            'thread_id' => "task:{$row->task_id}:{$row->id}",
            'reset' => $mode === self::START,
            'kind' => 'task',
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
            'task' => [
                'task_id' => $task->id,
                'name' => (string)$task->name,
                'project_id' => $task->project_id,
                'project' => (string)Project::whereId($task->project_id)->value('name'),
                'custom_fields' => ProjectFieldService::buildReadableSummaryForTask($task),
                'round' => $row->round,
                'mode' => $mode,
                'text' => $text,
                'now' => Carbon::now()->format('Y-m-d H:i l'),
            ],
            'input' => ['text' => '', 'images' => []],
            'locale' => !$locale || str_contains(strtolower($locale), 'zh') ? 'zh' : 'en',
            'callback' => [
                'url' => AgentService::CALLBACK_URL,
                'meta' => ['type' => 'task', 'assignment' => $row->id, 'feature' => Usage::TASK, 'employee' => $bot->userid, 'initiator' => $user->userid],
            ],
        ];
    }

    /**
     * 问题之后讨论区里人说的话（到这条为止，最多 20 条）
     */
    private static function replies(AiTaskAssignment $row, WebSocketDialogMsg $msg): string
    {
        $msgs = WebSocketDialogMsg::with(['user'])
            ->whereDialogId($msg->dialog_id)
            ->where('id', '>', $row->question_msg_id)
            ->where('id', '<=', $msg->id)
            ->orderByDesc('id')->take(20)->get()->reverse();
        $lines = [];
        foreach ($msgs as $item) {
            if (!$item->user || $item->user->bot) {
                continue;
            }
            $content = trim((string)$item->extractMessageContent());
            if ($content !== '') {
                $lines[] = $item->user->nickname . '：' . $content;
            }
        }
        return mb_substr(implode("\n", $lines), 0, 4000);
    }

    /**
     * 产出文档存为任务附件并以员工署名发进讨论区（回调里没有登录用户，不走 sendMsgFilesFromPath 的成员校验）
     */
    private static function attach(ProjectTask $task, User $bot, string $name, string $document): void
    {
        $dir = storage_path('app/tmp/ai-task');
        Base::makeDir($dir);
        $local = $dir . '/' . $task->id . '-' . Base::generatePassword(12) . '.md';
        file_put_contents($local, $document);
        try {
            $data = Base::uploadFromPath([
                'path_local' => $local,
                'name' => $name,
                'type' => 'more',
                'path' => 'uploads/chat/' . date('Ym') . '/' . $task->dialog_id . '/',
                'fileName' => $name,
            ]);
        } finally {
            if (is_file($local)) {
                unlink($local);
            }
        }
        if (Base::isError($data)) {
            throw new ApiException($data['msg']);
        }
        $file = $data['data'];
        $file['thumb'] = Base::unFillUrl($file['thumb'] ?? '');
        $file['size'] *= 1024;
        ProjectTaskFile::createInstance([
            'project_id' => $task->project_id,
            'task_id' => $task->id,
            'name' => $file['name'],
            'size' => $file['size'],
            'ext' => $file['ext'],
            'path' => $file['path'],
            'thumb' => $file['thumb'],
            'userid' => $bot->userid,
        ])->save();
        $result = WebSocketDialogMsg::sendMsg(null, $task->dialog_id, 'file', $file, $bot->userid, true);
        if (Base::isError($result)) {
            throw new ApiException($result['msg']);
        }
    }

    private static function say(ProjectTask $task, User $bot, string $html): ?WebSocketDialogMsg
    {
        if (!$task->dialog_id) {
            return null;
        }
        // 员工的消息常在指派人、审阅人的请求里发出，要推给发起请求的这条连接（push_self）
        $result = WebSocketDialogMsg::sendMsg(null, $task->dialog_id, 'text', ['type' => 'html', 'text' => $html], $bot->userid, true, false, false);
        return Base::isSuccess($result) ? $result['data'] : null;
    }

    /**
     * 员工的固定提示：讨论区人人可见，存原文（动态值放 args）由客户端按各自语言翻译；AI 写的内容走 say
     *
     * @param string|array $content 原文，或 {content, args}
     * @param int[] $mentions 要 @ 的人，会收到提醒
     */
    private static function notice(ProjectTask $task, User $bot, string|array $content, array $mentions = []): void
    {
        if (!$task->dialog_id) {
            return;
        }
        $msg = ['type' => 'content', 'content' => [is_array($content) ? $content : ['content' => $content]]];
        if ($mentions) {
            $msg['mentions'] = WebSocketDialogMsg::templateMentions($mentions);
        }
        WebSocketDialogMsg::sendMsg(null, $task->dialog_id, 'template', $msg, $bot->userid, true, false, false);
    }

    /**
     * 任务负责人；没有负责人时为指派人
     *
     * @return int[]
     */
    private static function owners(ProjectTask $task, AiTaskAssignment $row): array
    {
        $owners = ProjectTaskUser::whereTaskId($task->id)->whereOwner(1)->pluck('userid')->map('intval')->all();
        return $owners ?: [$row->userid];
    }

    private static function mentions(array $userids): string
    {
        $names = User::nicknameMap($userids);
        $html = '';
        foreach ($userids as $userid) {
            $html .= '<span class="mention user" data-id="' . intval($userid) . '">@' . self::escape((string)($names[$userid] ?? $userid)) . '</span> ';
        }
        return $html;
    }

    /**
     * 正文前 @ 这些人：正文以段落开头时放进第一段，否则单独一段
     */
    private static function addressed(array $userids, string $html): string
    {
        $mentions = self::mentions($userids);
        $html = ltrim($html);
        return str_starts_with($html, '<p>') ? '<p>' . $mentions . substr($html, 3) : '<p>' . $mentions . '</p>' . $html;
    }

    /**
     * AI 写的说明转 HTML，原始 HTML 一律转义
     */
    private static function markdown(string $text): string
    {
        try {
            return (new CommonMarkConverter(['html_input' => 'escape', 'allow_unsafe_links' => false]))->convert($text)->getContent();
        } catch (\Throwable) {
            return '<p>' . nl2br(self::escape($text)) . '</p>';
        }
    }

    private static function escape(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES);
    }

    /**
     * 附件文件名：去掉不能做文件名的字符，第二轮起加版本号
     */
    private static function fileName(string $title, int $round): string
    {
        $name = trim(preg_replace('/[\\\\\/:*?"<>|\r\n\t]+/u', ' ', $title));
        $name = mb_substr($name ?: 'document', 0, 60);
        return ($round > 1 ? "{$name} v{$round}" : $name) . '.md';
    }
}
