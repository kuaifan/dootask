<?php

namespace App\Module\AiProactive;

use App\Models\AiFocus;
use App\Models\AiFollowupIgnore;
use App\Models\AiTrigger;
use App\Models\AiTriggerRun;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\Report;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogMsgRead;
use App\Models\WebSocketDialogMsgTodo;
use App\Module\AiMemory\Focus;
use App\Module\Doo;
use App\Module\ReportTemplate;
use Carbon\Carbon;

/**
 * 取数：主动消息要用的事实由主程序查好，没事就不叫 AI
 */
class Facts
{
    private const TASK_LIMIT = 20;
    private const MSG_LIMIT = 10;
    private const TEXT_MAX = 120;

    /** 跟进：一条消息最多几个任务、多久内到期、多久没人动过 */
    public const FOLLOWUP_LIMIT = 5;
    private const FOLLOWUP_DUE_HOURS = 24;
    private const FOLLOWUP_IDLE_HOURS = 48;

    /**
     * 晨间简报：我负责的今天到期 / 已逾期的任务、上次简报以来 @我 未读的消息、未完成的待办、因每天条数上限没发的主动消息
     * - 列表有条数上限，counts 是全部的数量；已删除的会话不算
     * - 关注项目的任务、关注的人发的消息排前面（focus=true）；focus 是本周目标，set_goals 为周一该提醒设新目标
     *
     * @return array{tasks: array, mentions: array, todos: array, held: string[], focus: array{goals: string[], set_goals: bool}, counts: array{tasks: int, overdue: int, mentions: int, todos: int}}
     */
    public static function brief(User $user, Carbon $now): array
    {
        $focus = AiFocus::whereUserid($user->userid)->first();
        $focusProjects = $focus?->projects ?? [];
        $focusUsers = $focus?->users ?? [];
        $mine = fn() => ProjectTask::whereNull('complete_at')
            ->whereNull('archived_at')
            ->whereNotNull('end_at')
            ->whereHas('taskUser', fn($query) => $query->where('userid', $user->userid)->where('owner', 1));
        $dueToday = $mine()->whereBetween('end_at', [$now, $now->copy()->endOfDay()]);
        $overdue = $mine()->where('end_at', '<', $now);
        $taskCounts = ['today' => $dueToday->count(), 'overdue' => $overdue->count()];
        // 今天到期的排前面，剩下的名额给最近逾期的，两组里都是关注项目的在前；数量另外按全部算
        $tasks = self::focusFirst($dueToday->with('project'), 'project_id', $focusProjects)->orderBy('end_at')->take(self::TASK_LIMIT)->get();
        $room = self::TASK_LIMIT - $tasks->count();
        if ($room > 0) {
            $tasks = $tasks->concat(self::focusFirst($overdue->with('project'), 'project_id', $focusProjects)->orderByDesc('end_at')->take($room)->get());
        }
        $tasks = $tasks->map(fn(ProjectTask $task) => [
                'id' => $task->id,
                'name' => $task->name,
                'project' => (string)$task->project?->name,
                'end_at' => Carbon::parse($task->end_at)->format('Y-m-d H:i'),
                'overdue' => Carbon::parse($task->end_at)->lt($now),
                'focus' => in_array($task->project_id, $focusProjects),
            ])->all();

        $last = AiTriggerRun::whereUserid($user->userid)->whereProjectId(0)
            ->where('key', Routines::MORNING_BRIEF)
            ->whereIn('status', [AiTriggerRun::SENT, AiTriggerRun::EMPTY])
            ->where('slot', '<', $now->copy()->startOfMinute())
            ->max('slot');
        $since = $last ? Carbon::parse($last) : $now->copy()->subDay();
        $mentionQuery = WebSocketDialogMsg::whereIn('id', WebSocketDialogMsgRead::select('msg_id')
                ->whereUserid($user->userid)
                ->whereMention(1)
                ->whereNull('read_at'))
            ->whereIn('dialog_id', WebSocketDialog::select('id'))
            ->where('created_at', '>=', $since);
        $mentionCount = (clone $mentionQuery)->count();
        $mentions = self::focusFirst($mentionQuery, 'userid', $focusUsers)
            ->orderByDesc('id')
            ->take(self::MSG_LIMIT)
            ->get()
            ->map(fn(WebSocketDialogMsg $msg) => [
                'msg_id' => $msg->id,
                'dialog_id' => $msg->dialog_id,
                'dialog' => self::dialogName($msg),
                'from' => User::userid2nickname($msg->userid),
                'text' => self::text($msg),
                'at' => $msg->created_at?->format('m-d H:i'),
                'focus' => in_array($msg->userid, $focusUsers),
            ])->all();

        $todoQuery = WebSocketDialogMsgTodo::whereUserid($user->userid)->whereNull('done_at')
            ->whereIn('dialog_id', WebSocketDialog::select('id'));
        $todoCount = (clone $todoQuery)->count();
        $todoRows = $todoQuery->orderByDesc('id')->take(self::MSG_LIMIT)->get();
        $todoMsgs = WebSocketDialogMsg::whereIn('id', $todoRows->pluck('msg_id'))->get()->keyBy('id');
        $todos = [];
        foreach ($todoRows as $row) {
            $msg = $todoMsgs->get($row->msg_id);
            if ($msg) {
                $todos[] = [
                    'msg_id' => $msg->id,
                    'dialog_id' => $msg->dialog_id,
                    'dialog' => self::dialogName($msg),
                    'from' => User::userid2nickname($msg->userid),
                    'text' => self::text($msg),
                ];
            }
        }

        return [
            'tasks' => $tasks,
            'mentions' => $mentions,
            'todos' => $todos,
            'held' => self::held($user, $since, $now),
            'focus' => [
                'goals' => Focus::resolve(intval($user->userid), $now)['goals'],
                'set_goals' => Focus::needsGoals($focus, $now),
            ],
            'counts' => [
                'tasks' => $taskCounts['today'] + $taskCounts['overdue'],
                'overdue' => $taskCounts['overdue'],
                'mentions' => $mentionCount,
                'todos' => $todoCount,
            ],
        ];
    }

    public static function briefEmpty(array $facts): bool
    {
        return !$facts['tasks'] && !$facts['mentions'] && !$facts['todos'] && !$facts['held'] && !$facts['focus']['set_goals'];
    }

    /**
     * 跟进我派出的事：我创建、负责人是别人、24 小时内到期或已逾期、48 小时没人动过（任务没改过、讨论区没新消息）的任务
     * - 点过「不用管」的、今天已经跟进过的不再出现；关注项目的、关注的人负责的排前面（focus=true），其次到期近的，最多 FOLLOWUP_LIMIT 个
     *
     * @return array{tasks: array<int, array{id: int, name: string, project: string, start_at: string, end_at: string, overdue: bool, owners: array, last_active: string}>}
     */
    public static function followup(User $user, Carbon $now): array
    {
        $idleSince = $now->copy()->subHours(self::FOLLOWUP_IDLE_HOURS);
        $shown = AiTriggerRun::whereUserid($user->userid)->whereProjectId(0)
            ->where('key', Routines::FOLLOWUP)
            ->whereStatus(AiTriggerRun::SENT)
            ->where('created_at', '>=', $now->copy()->startOfDay())
            ->get()
            ->flatMap(fn(AiTriggerRun $run) => (array)($run->summary['tasks'] ?? []))
            ->all();
        $focus = AiFocus::whereUserid($user->userid)->first();
        $focusProjects = $focus?->projects ?? [];
        $focusUsers = $focus?->users ?? [];
        $candidates = fn() => ProjectTask::whereUserid($user->userid)
            ->whereNull('complete_at')
            ->whereNull('archived_at')
            ->whereNotNull('end_at')
            ->where('end_at', '<=', $now->copy()->addHours(self::FOLLOWUP_DUE_HOURS))
            ->where('updated_at', '<', $idleSince)
            ->whereHas('taskUser', fn($query) => $query->where('owner', 1)->where('userid', '!=', $user->userid))
            ->whereDoesntHave('taskUser', fn($query) => $query->where('owner', 1)->where('userid', $user->userid))
            ->whereNotIn('id', AiFollowupIgnore::whereUserid($user->userid)->select('task_id'))
            ->whereNotIn('id', $shown)
            ->whereNotExists(fn($query) => $query->selectRaw('1')
                ->from('web_socket_dialog_msgs')
                ->whereColumn('web_socket_dialog_msgs.dialog_id', 'project_tasks.dialog_id')
                ->where('web_socket_dialog_msgs.created_at', '>=', $idleSince))
            ->with('project')
            ->orderByDesc('end_at');
        $focused = fn($query) => $query->whereIn('project_id', $focusProjects)
            ->orWhereHas('taskUser', fn($query) => $query->where('owner', 1)->whereIn('userid', $focusUsers));
        $tasks = $focusProjects || $focusUsers
            ? $candidates()->where($focused)->take(self::FOLLOWUP_LIMIT)->get()
            : collect();
        $room = self::FOLLOWUP_LIMIT - $tasks->count();
        if ($room > 0) {
            $tasks = $tasks->concat($candidates()->whereNotIn('id', $tasks->pluck('id'))->take($room)->get());
        }
        $focusTasks = ProjectTaskUser::whereIn('task_id', $tasks->pluck('id'))->whereOwner(1)->whereIn('userid', $focusUsers)->pluck('task_id')->all();

        $owners = ProjectTaskUser::whereIn('task_id', $tasks->pluck('id'))->whereOwner(1)->get()->groupBy('task_id');
        $nicknames = User::whereIn('userid', $owners->flatten()->pluck('userid')->unique())->pluck('nickname', 'userid');
        $lastMsgs = WebSocketDialogMsg::whereIn('dialog_id', $tasks->pluck('dialog_id')->filter())
            ->groupBy('dialog_id')
            ->selectRaw('dialog_id, MAX(created_at) as last_at')
            ->pluck('last_at', 'dialog_id');
        return [
            'tasks' => $tasks->map(function (ProjectTask $task) use ($owners, $nicknames, $lastMsgs, $now, $focusProjects, $focusTasks) {
                $lastActive = $task->updated_at;
                if (isset($lastMsgs[$task->dialog_id]) && Carbon::parse($lastMsgs[$task->dialog_id])->gt($lastActive)) {
                    $lastActive = Carbon::parse($lastMsgs[$task->dialog_id]);
                }
                return [
                    'id' => $task->id,
                    'name' => (string)$task->name,
                    'project' => (string)$task->project?->name,
                    'start_at' => $task->start_at ? Carbon::parse($task->start_at)->format('Y-m-d H:i') : '',
                    'end_at' => Carbon::parse($task->end_at)->format('Y-m-d H:i'),
                    'overdue' => Carbon::parse($task->end_at)->lt($now),
                    'owners' => ($owners[$task->id] ?? collect())->map(fn(ProjectTaskUser $row) => [
                        'userid' => intval($row->userid),
                        'nickname' => (string)($nicknames[$row->userid] ?? ''),
                    ])->values()->all(),
                    'last_active' => $lastActive?->format('Y-m-d H:i') ?? '',
                    'focus' => in_array($task->project_id, $focusProjects) || in_array($task->id, $focusTasks),
                ];
            })->all(),
        ];
    }

    /**
     * 关注的排前面：某一列在关注列表里的优先
     */
    private static function focusFirst($query, string $column, array $ids)
    {
        if (!$ids) {
            return $query;
        }
        return $query->orderByRaw("{$column} in (" . implode(',', array_map('intval', $ids)) . ') desc');
    }

    /**
     * 上次简报以来，因每天条数上限没发的主动消息（名称）
     *
     * @return string[]
     */
    private static function held(User $user, Carbon $since, Carbon $now): array
    {
        $runs = AiTriggerRun::whereUserid($user->userid)->whereProjectId(0)
            ->whereStatus(AiTriggerRun::SKIPPED)
            ->where('reason', Dispatcher::HELD_REASON)
            ->where('slot', '>=', $since)
            ->where('slot', '<', $now->copy()->startOfMinute())
            ->orderBy('slot')
            ->get();
        $titles = AiTrigger::whereIn('id', $runs->pluck('trigger_id')->filter())->pluck('title', 'id');
        return $runs->map(fn(AiTriggerRun $run) => $run->key === Routines::CUSTOM
                ? (string)($titles[$run->trigger_id] ?? '')
                : Doo::translate(Routines::NAMES[$run->key] ?? '', (string)$user->lang))
            ->filter()->unique()->values()->all();
    }

    /**
     * 日报 / 周报草稿：本周期已提交时为 null；done、unfinished 都为空时也不必起草
     *
     * @return array{type: string, sign: string, title: string, content: string, receivers: int[], done: array, unfinished: array}|null
     */
    public static function report(User $user, string $type): ?array
    {
        $draft = ReportTemplate::draft($user, $type);
        if ($draft === null) {
            return null;
        }
        $last = Report::whereUserid($user->userid)->orderByDesc('created_at')->first();
        return [
            'type' => $type,
            'sign' => $draft['data']['sign'],
            'title' => $draft['data']['title'],
            'content' => $draft['data']['content'],
            'receivers' => $last ? array_values(array_map('intval', $last->receives)) : [],
            'done' => $draft['done'],
            'unfinished' => $draft['unfinished'],
        ];
    }

    public static function reportEmpty(array $facts): bool
    {
        return !$facts['done'] && !$facts['unfinished'];
    }

    private static function dialogName(WebSocketDialogMsg $msg): string
    {
        $dialog = WebSocketDialog::find($msg->dialog_id);
        if (!$dialog) {
            return '';
        }
        return $dialog->type === 'group' ? (string)$dialog->getGroupName() : User::userid2nickname($msg->userid);
    }

    private static function text(WebSocketDialogMsg $msg): string
    {
        $text = preg_replace('/\s+/u', ' ', trim($msg->extractMessageContent()));
        return mb_strlen($text) > self::TEXT_MAX ? mb_substr($text, 0, self::TEXT_MAX) . '…' : $text;
    }
}
