<?php

namespace App\Module\AiProject;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\AiProjectEmployee;
use App\Models\Project;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiProactive\Routines;
use App\Module\Doo;
use Cache;

/**
 * 项目里的员工：项目负责人放进一个员工、开关四项职责，保存的人是开启人，职责用开启人的身份运行
 */
class ProjectEmployees
{
    public const WEEKLY_REPORT = 'weekly_report';
    public const RISK_CHECK = 'risk_check';
    public const TASK_COMPLETE = 'task_complete';
    public const ANSWER = 'answer';

    /** 四项职责的默认开关 */
    public const DUTIES = [
        self::WEEKLY_REPORT => true,
        self::RISK_CHECK => true,
        self::TASK_COMPLETE => true,
        self::ANSWER => false,
    ];

    /** 职责暂停的原因（设置页和项目群里的提醒） */
    public const PAUSED_ENABLER = '开启人已不在项目里或已停用，职责已暂停。项目负责人重新保存后改由自己开启。';
    public const PAUSED_SCOPE = '开启人不在这个员工的服务范围内，职责已暂停。项目负责人重新保存后改由自己开启。';
    public const PAUSED_EMPLOYEE = '这个员工已停用或不能放进项目，职责已暂停。';

    private const NOTICE_DAYS = 30;

    /**
     * 项目设置里「AI 员工」一块的数据（仅项目负责人）
     */
    public static function detail(Project $project, User $user): array
    {
        $row = AiProjectEmployee::whereProjectId($project->id)->first();
        $employee = $row ? AiEmployee::whereUserid($row->employee_userid)->first() : null;
        $bot = $row ? User::whereUserid($row->employee_userid)->first() : null;
        return [
            'employee' => $row && $bot ? ['userid' => $bot->userid, 'name' => (string)$bot->nickname, 'avatar' => (string)$bot->userimg] : null,
            'enabler' => $row ? ['userid' => $row->userid, 'nickname' => User::userid2nickname($row->userid)] : null,
            'duties' => self::duties($row?->duties),
            'paused' => $row && $employee ? Doo::translate((string)self::pausedReason($project, $row, $employee)) : '',
            'options' => self::options($user),
            'proactive_enabled' => Routines::setting()['enabled'],
        ];
    }

    /**
     * 保存：放进 / 换掉 / 移除员工；保存的人成为开启人
     *
     * @param int $employeeUserid 员工的机器人账号，0 为移除
     */
    public static function save(Project $project, User $user, int $employeeUserid, $duties): void
    {
        $row = AiProjectEmployee::whereProjectId($project->id)->first();
        $old = $row ? intval($row->employee_userid) : 0;
        if ($employeeUserid <= 0) {
            if ($row) {
                $row->delete();
                self::leaveDialog($project, $old);
            }
            return;
        }
        if ($employeeUserid !== $old && !in_array($employeeUserid, array_column(self::options($user), 'userid'), true)) {
            throw new ApiException('这个员工不能放进项目');
        }
        $employee = AiEmployee::whereUserid($employeeUserid)->first();
        if (!$employee || !EmployeeAccess::canJoinProject($employee)
            || !EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            throw new ApiException('这个员工不能放进项目');
        }
        $data = [
            'project_id' => $project->id,
            'employee_userid' => $employeeUserid,
            'userid' => $user->userid,
            'duties' => self::duties($duties),
        ];
        AiProjectEmployee::updateInsert(['project_id' => $project->id], $data);
        if ($old && $old !== $employeeUserid) {
            self::leaveDialog($project, $old);
        }
        self::joinDialog($project, $employeeUserid, intval($user->userid));
        Cache::forget(self::noticeKey($project->id));
    }

    /**
     * 能放进项目的员工：启用、工作范围允许、当前用户在服务范围内
     */
    public static function options(User $user): array
    {
        $departments = EmployeeAccess::departmentIds($user);
        $employees = AiEmployee::get()
            ->filter(fn(AiEmployee $employee) => EmployeeAccess::canJoinProject($employee)
                && EmployeeAccess::canUse($employee, intval($user->userid), $departments));
        $bots = User::whereIn('userid', $employees->pluck('userid'))->get()->keyBy('userid');
        return $employees->map(fn(AiEmployee $employee) => isset($bots[$employee->userid]) ? [
            'userid' => intval($employee->userid),
            'name' => (string)$bots[$employee->userid]->nickname,
            'avatar' => (string)$bots[$employee->userid]->userimg,
            'intro' => (string)$employee->intro,
        ] : null)->filter()->values()->all();
    }

    /**
     * 职责运行前的复查：主动消息总开关、项目、员工、开启人；开启人失效时在项目群里提醒一次
     *
     * @param string|null $duty 要运行的职责，null 只查是否可用
     * @return array{project: Project, row: AiProjectEmployee, employee: AiEmployee, bot: User, enabler: User}|null
     */
    public static function context(int $projectId, ?string $duty): ?array
    {
        if (!Routines::setting()['enabled']) {
            return null;
        }
        $row = AiProjectEmployee::whereProjectId($projectId)->first();
        if (!$row || ($duty !== null && empty($row->duties[$duty]))) {
            return null;
        }
        $project = Project::whereId($projectId)->whereNull('archived_at')->first();
        $employee = AiEmployee::whereUserid($row->employee_userid)->first();
        $bot = User::whereUserid($row->employee_userid)->first();
        if (!$project || !$employee || !$bot) {
            return null;
        }
        $reason = self::pausedReason($project, $row, $employee);
        if ($reason !== null) {
            if ($reason !== self::PAUSED_EMPLOYEE) {
                self::noticePaused($project, $bot, $reason);
            }
            return null;
        }
        return [
            'project' => $project,
            'row' => $row,
            'employee' => $employee,
            'bot' => $bot,
            'enabler' => User::whereUserid($row->userid)->first(),
        ];
    }

    /**
     * 放在这个项目里、开着某项职责的员工（新任务补全按项目过滤用）
     *
     * @return int[] 项目 id
     */
    public static function projectsWith(string $duty): array
    {
        return AiProjectEmployee::get()
            ->filter(fn(AiProjectEmployee $row) => !empty($row->duties[$duty]))
            ->pluck('project_id')->map('intval')->values()->all();
    }

    /**
     * 补齐四项职责的开关（没给的用默认）
     *
     * @return array<string, bool>
     */
    public static function duties($value): array
    {
        $value = is_array($value) ? $value : [];
        $duties = [];
        foreach (self::DUTIES as $key => $default) {
            $duties[$key] = array_key_exists($key, $value) ? (bool)$value[$key] : $default;
        }
        return $duties;
    }

    /**
     * 员工离开项目群（移除员工、换人、员工被删）
     */
    public static function leaveDialog(Project $project, int $botUserid): void
    {
        $dialog = $project->dialog_id ? WebSocketDialog::find($project->dialog_id) : null;
        $dialog?->exitGroup($botUserid, 'remove', false);
    }

    private static function joinDialog(Project $project, int $botUserid, int $inviter): void
    {
        $dialog = $project->dialog_id ? WebSocketDialog::find($project->dialog_id) : null;
        $dialog?->joinGroup($botUserid, $inviter, false);
    }

    private static function pausedReason(Project $project, AiProjectEmployee $row, AiEmployee $employee): ?string
    {
        if (!EmployeeAccess::canJoinProject($employee)) {
            return self::PAUSED_EMPLOYEE;
        }
        $enabler = User::whereUserid($row->userid)->whereBot(0)->whereNull('disable_at')->first();
        if (!$enabler || !ProjectUser::whereProjectId($project->id)->whereUserid($row->userid)->exists()) {
            return self::PAUSED_ENABLER;
        }
        if (!EmployeeAccess::canUse($employee, intval($enabler->userid), EmployeeAccess::departmentIds($enabler))) {
            return self::PAUSED_SCOPE;
        }
        return null;
    }

    private static function noticePaused(Project $project, User $bot, string $reason): void
    {
        if (!$project->dialog_id || !Cache::add(self::noticeKey($project->id), 1, now()->addDays(self::NOTICE_DAYS))) {
            return;
        }
        // 项目群里人人可见：存原文，客户端按各自语言翻译
        WebSocketDialogMsg::sendMsg(null, $project->dialog_id, 'template', [
            'type' => 'content', 'content' => $reason,
        ], $bot->userid, false, false, true);
    }

    private static function noticeKey(int $projectId): string
    {
        return "ai-project-paused:{$projectId}";
    }
}
