<?php

namespace App\Module\AiProject;

use App\Models\AiTriggerRun;
use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * 项目职责的取数：只看项目成员都能看到的主任务（未归档、可见性为项目人员）
 */
class ProjectFacts
{
    private const LIST_LIMIT = 20;
    private const TEXT_MAX = 500;

    /** 风险巡检：每次最多几张卡、没负责人多久算风险、多久没动静、同一任务多久内不重复 */
    public const RISK_LIMIT = 5;
    private const UNOWNED_HOURS = 24;
    private const IDLE_DAYS = 7;
    private const RISK_REPEAT_DAYS = 7;

    /** 有问必答：问题至少几个字 */
    private const QUESTION_MIN = 6;

    /**
     * 项目周报：过去 7 天完成的、新建的、已逾期的、接下来 7 天到期的、没负责人的
     *
     * @return array{done: array, overdue: array, upcoming: array, counts: array{done: int, created: int, overdue: int, upcoming: int, unowned: int, updated: int}}
     */
    public static function weekly(Project $project, Carbon $now): array
    {
        $since = $now->copy()->subDays(7);
        $base = fn() => self::tasks($project);
        $open = fn() => $base()->whereNull('complete_at');
        $done = $base()->whereBetween('complete_at', [$since, $now]);
        $overdue = $open()->whereNotNull('end_at')->where('end_at', '<', $now);
        $upcoming = $open()->whereBetween('end_at', [$now, $now->copy()->addDays(7)]);
        return [
            'done' => self::items((clone $done)->orderByDesc('complete_at')->take(self::LIST_LIMIT)->get()),
            'overdue' => self::items((clone $overdue)->orderBy('end_at')->take(self::LIST_LIMIT)->get()),
            'upcoming' => self::items((clone $upcoming)->orderBy('end_at')->take(self::LIST_LIMIT)->get()),
            'counts' => [
                'done' => $done->count(),
                'created' => $base()->where('created_at', '>=', $since)->count(),
                'overdue' => $overdue->count(),
                'upcoming' => $upcoming->count(),
                'unowned' => $open()->whereDoesntHave('taskUser', fn($query) => $query->where('owner', 1))->count(),
                'updated' => $base()->where('updated_at', '>=', $since)->count(),
            ],
        ];
    }

    /**
     * 一周没有动静：没完成、没新建、没改动
     */
    public static function weeklyEmpty(array $facts): bool
    {
        return !$facts['counts']['done'] && !$facts['counts']['created'] && !$facts['counts']['updated'];
    }

    /**
     * 风险巡检：已逾期（有负责人）、没负责人超过一天、7 天没动静（有负责人，任务没改过、讨论区没新消息）
     * - 同一任务 7 天内只提一次；按逾期、没负责人、没动静排，最多 RISK_LIMIT 个
     *
     * @return array{tasks: array<int, array{id: int, name: string, kind: string, end_at: string, owners: array, last_active: string}>}
     */
    public static function risk(Project $project, Carbon $now): array
    {
        $shown = AiTriggerRun::whereProjectId($project->id)
            ->where('key', ProjectDuty::RISK)
            ->whereStatus(AiTriggerRun::SENT)
            ->where('created_at', '>=', $now->copy()->subDays(self::RISK_REPEAT_DAYS))
            ->get()
            ->flatMap(fn(AiTriggerRun $run) => (array)($run->summary['tasks'] ?? []))
            ->all();
        $idleSince = $now->copy()->subDays(self::IDLE_DAYS);
        $open = fn() => self::tasks($project)->whereNull('complete_at')->whereNotIn('id', $shown);
        $owned = fn($query) => $query->where('owner', 1);

        $found = [];
        $groups = [
            'overdue' => fn() => $open()->whereHas('taskUser', $owned)
                ->whereNotNull('end_at')->where('end_at', '<', $now)->orderBy('end_at'),
            'unowned' => fn() => $open()->whereDoesntHave('taskUser', $owned)
                ->where('created_at', '<', $now->copy()->subHours(self::UNOWNED_HOURS))->orderBy('created_at'),
            'idle' => fn() => $open()->whereHas('taskUser', $owned)
                ->where(fn($query) => $query->whereNull('end_at')->orWhere('end_at', '>=', $now))
                ->where('updated_at', '<', $idleSince)
                ->whereNotExists(fn($query) => $query->selectRaw('1')
                    ->from('web_socket_dialog_msgs')
                    ->whereColumn('web_socket_dialog_msgs.dialog_id', 'project_tasks.dialog_id')
                    ->where('web_socket_dialog_msgs.created_at', '>=', $idleSince))
                ->orderBy('updated_at'),
        ];
        foreach ($groups as $kind => $query) {
            $room = self::RISK_LIMIT - count($found);
            if ($room <= 0) {
                break;
            }
            foreach (self::items($query()->take($room)->get()) as $item) {
                $found[] = $item + ['kind' => $kind];
            }
        }
        return ['tasks' => $found];
    }

    /**
     * 像不像一个问题：问号结尾，或带疑问词；太短的不算
     */
    public static function isQuestion(string $text): bool
    {
        $text = trim(preg_replace('/\s+/u', ' ', $text));
        if (mb_strlen($text) < self::QUESTION_MIN) {
            return false;
        }
        if (preg_match('/[?？]\s*$/u', $text)) {
            return true;
        }
        return (bool)preg_match('/(怎么|如何|为什么|为啥|是否|有没有|能不能|可不可以|是不是|哪里|哪个|哪些|什么时候|多少|谁(负责|知道|有)|[吗呢]\s*[。.!！]?$|^(how|what|why|when|where|which|who|is there|can|could|does|do)\b)/iu', $text);
    }

    /**
     * 有问必答的候选：项目群里在 [from, to) 发出的、像问题的文字消息
     * - 不是机器人、转发、回复，没有 @ 任何人
     *
     * @return Collection<int, WebSocketDialogMsg>
     */
    public static function questions(int $dialogId, Carbon $from, Carbon $to): Collection
    {
        return WebSocketDialogMsg::whereDialogId($dialogId)
            ->whereType('text')
            ->where('bot', 0)
            ->where('userid', '>', 0)
            ->where('reply_id', 0)
            ->where('forward_id', 0)
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to)
            ->get()
            ->filter(fn(WebSocketDialogMsg $msg) => !str_contains((string)($msg->msg['text'] ?? ''), 'class="mention')
                && self::isQuestion(self::text($msg)))
            ->values();
    }

    /**
     * 问题发出后还没有别人说过话（机器人、提问人自己的不算）
     */
    public static function unanswered(WebSocketDialogMsg $question): bool
    {
        return !WebSocketDialogMsg::whereDialogId($question->dialog_id)
            ->where('id', '>', $question->id)
            ->where('bot', 0)
            ->where('userid', '>', 0)
            ->where('userid', '!=', $question->userid)
            ->exists();
    }

    /**
     * 有问必答交给 AI 的数据：问题、提问人
     */
    public static function answer(Project $project, WebSocketDialogMsg $question): array
    {
        return [
            'asker' => User::userid2nickname($question->userid),
            'question' => self::text($question),
        ];
    }

    public static function text(WebSocketDialogMsg $msg): string
    {
        $text = preg_replace('/\s+/u', ' ', trim($msg->extractMessageContent()));
        return mb_strlen($text) > self::TEXT_MAX ? mb_substr($text, 0, self::TEXT_MAX) . '…' : $text;
    }

    private static function tasks(Project $project)
    {
        return ProjectTask::whereProjectId($project->id)
            ->where('parent_id', 0)
            ->whereNull('archived_at')
            ->where('visibility', 1);
    }

    /**
     * @return array<int, array{id: int, name: string, end_at: string, complete_at: string, owners: array, last_active: string}>
     */
    private static function items(Collection $tasks): array
    {
        if ($tasks->isEmpty()) {
            return [];
        }
        $owners = ProjectTaskUser::whereIn('task_id', $tasks->pluck('id'))->whereOwner(1)->get()->groupBy('task_id');
        $nicknames = User::whereIn('userid', $owners->flatten()->pluck('userid')->unique())->pluck('nickname', 'userid');
        $lastMsgs = WebSocketDialogMsg::whereIn('dialog_id', $tasks->pluck('dialog_id')->filter())
            ->groupBy('dialog_id')
            ->selectRaw('dialog_id, MAX(created_at) as last_at')
            ->pluck('last_at', 'dialog_id');
        return $tasks->map(function (ProjectTask $task) use ($owners, $nicknames, $lastMsgs) {
            $lastActive = $task->updated_at;
            if (isset($lastMsgs[$task->dialog_id]) && Carbon::parse($lastMsgs[$task->dialog_id])->gt($lastActive)) {
                $lastActive = Carbon::parse($lastMsgs[$task->dialog_id]);
            }
            return [
                'id' => $task->id,
                'name' => (string)$task->name,
                'end_at' => $task->end_at ? Carbon::parse($task->end_at)->format('Y-m-d H:i') : '',
                'complete_at' => $task->complete_at ? Carbon::parse($task->complete_at)->format('Y-m-d H:i') : '',
                'owners' => ($owners[$task->id] ?? collect())->map(fn(ProjectTaskUser $row) => [
                    'userid' => intval($row->userid),
                    'nickname' => (string)($nicknames[$row->userid] ?? ''),
                ])->values()->all(),
                'last_active' => $lastActive?->format('Y-m-d H:i') ?? '',
            ];
        })->all();
    }
}
