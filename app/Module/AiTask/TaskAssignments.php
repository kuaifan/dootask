<?php

namespace App\Module\AiTask;

use App\Exceptions\ApiException;
use App\Models\AbstractModel;
use App\Models\AiEmployee;
use App\Models\AiTaskAssignment;
use App\Models\Project;
use App\Models\ProjectPermission;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogUser;
use App\Module\AiAgent\AgentClient;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\Doo;
use App\Tasks\PushTask;

/**
 * 把任务交给员工：交出、审阅（通过 / 再改改 / 重试）、收回
 *
 * 员工显示在任务的「协助人员」一栏，但不写进 project_task_users，统计、权限、通知都不受影响。
 * 运行与产出见 TaskWork。
 */
class TaskAssignments
{
    /**
     * 任务详情里的「交给 AI 员工」：当前指派，以及我能交给哪些员工
     *
     * @return array{assignment: array|null, options: array}
     */
    public static function detail(ProjectTask $task, User $user): array
    {
        $row = AiTaskAssignment::whereTaskId($task->id)->first();
        return [
            'assignment' => $row ? self::client($row) : null,
            'options' => !$row && self::assignable($task) && self::canEdit($task) ? self::options($user) : [],
        ];
    }

    /**
     * 交给员工：能改这个任务的人，交给打开了「能被指派任务」、自己在「谁能用」范围内的员工
     */
    public static function assign(ProjectTask $task, User $user, int $employeeUserid): AiTaskAssignment
    {
        if (!self::assignable($task)) {
            throw new ApiException('只能交给未完成的主任务');
        }
        if (!self::canEdit($task)) {
            throw new ApiException('你没有修改这个任务的权限');
        }
        $employee = AiEmployee::whereUserid($employeeUserid)->first();
        if (!$employee || !EmployeeAccess::canTakeTask($employee)
            || !EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            throw new ApiException('这个员工不能接任务');
        }
        $row = AbstractModel::transaction(function () use ($task, $user, $employeeUserid) {
            if (AiTaskAssignment::whereTaskId($task->id)->lockForUpdate()->exists()) {
                throw new ApiException('这个任务已经交给了 AI 员工');
            }
            $row = AiTaskAssignment::createInstance([
                'task_id' => $task->id,
                'project_id' => $task->project_id,
                'employee_userid' => $employeeUserid,
                'userid' => $user->userid,
                'status' => AiTaskAssignment::WORKING,
                'round' => 1,
            ]);
            $row->save();
            return $row;
        });
        $dialog = self::dialog($task);
        $dialog->joinGroup($employeeUserid, $user->userid, false);
        TaskWork::start($row, TaskWork::START);
        return $row->refresh();
    }

    /**
     * 审阅：通过（结束指派）、再改改（带意见重做）、重试（没做成时重新开始）；负责人或指派人
     *
     * @param string $action approve | revise | retry
     */
    public static function review(ProjectTask $task, User $user, string $action, string $feedback): void
    {
        $row = self::reviewable($task, $user);
        if ($action === 'approve') {
            if ($row->status !== AiTaskAssignment::REVIEW) {
                throw new ApiException('员工还没做完');
            }
            self::remove($task, $row);
            return;
        }
        if ($action === 'revise') {
            $feedback = trim($feedback);
            if ($row->status !== AiTaskAssignment::REVIEW) {
                throw new ApiException('员工还没做完');
            }
            if ($feedback === '') {
                throw new ApiException('请写下要改的地方');
            }
            TaskWork::next($row, TaskWork::REVISE, mb_substr($feedback, 0, 2000));
            return;
        }
        if ($action === 'retry') {
            if ($row->status !== AiTaskAssignment::FAILED) {
                throw new ApiException('员工没有失败的运行');
            }
            TaskWork::next($row, TaskWork::START, '');
            return;
        }
        throw new ApiException('参数错误');
    }

    /**
     * 收回：停止运行并结束指派；负责人或指派人
     */
    public static function cancel(ProjectTask $task, User $user): void
    {
        $row = self::reviewable($task, $user);
        if ($row->status === AiTaskAssignment::WORKING && $row->run_id !== '') {
            try {
                AgentClient::cancel($row->run_id);
            } catch (\Throwable) {
                // 插件不可用时运行也回不来，照样收回
            }
        }
        self::remove($task, $row);
    }

    /**
     * 结束指派：删记录、员工离开讨论区
     */
    public static function remove(ProjectTask $task, AiTaskAssignment $row): void
    {
        $row->delete();
        if ($task->dialog_id && !WebSocketDialogUser::whereDialogId($task->dialog_id)->whereUserid($row->employee_userid)->whereImportant(1)->exists()) {
            WebSocketDialog::find($task->dialog_id)?->exitGroup($row->employee_userid, 'remove', false, false);
        }
        self::push($task, null, [$row->userid]);
    }

    /**
     * 能交给哪些员工：启用、打开了「能被指派任务」、当前用户在「谁能用」范围内
     */
    public static function options(User $user): array
    {
        $departments = EmployeeAccess::departmentIds($user);
        $employees = AiEmployee::get()
            ->filter(fn(AiEmployee $employee) => EmployeeAccess::canTakeTask($employee)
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
     * 给前端的指派（员工、指派人、状态）
     */
    public static function client(AiTaskAssignment $row): array
    {
        $bot = User::whereUserid($row->employee_userid)->first();
        return [
            'task_id' => $row->task_id,
            'employee' => ['userid' => $row->employee_userid, 'name' => (string)$bot?->nickname, 'avatar' => (string)$bot?->userimg],
            'userid' => $row->userid,
            'status' => $row->status,
            'error' => (string)$row->error !== '' ? Doo::translate($row->error) : '',
            'round' => $row->round,
            'updated_at' => $row->updated_at?->toDateTimeString(),
        ];
    }

    /**
     * 状态变化推给任务相关人员和指派人，任务详情据此刷新
     *
     * @param int[] $extra 另外要推的人（已删除的指派的指派人）
     */
    public static function push(ProjectTask $task, ?AiTaskAssignment $row, array $extra = []): void
    {
        $userids = array_values(array_unique(array_merge($task->relationUserids(), $extra, $row ? [$row->userid] : [])));
        PushTask::push([
            'userid' => $userids,
            'msg' => [
                'type' => 'aiTask',
                'data' => ['task_id' => $task->id, 'assignment' => $row ? self::client($row) : null],
            ],
        ]);
    }

    /**
     * 任务讨论区；没有就建一个（同 api/project/task/dialog）
     */
    public static function dialog(ProjectTask $task): WebSocketDialog
    {
        AbstractModel::transaction(function () use ($task) {
            if (empty($task->dialog_id)) {
                $task->lockForUpdate();
                $dialog = WebSocketDialog::createGroup($task->name, $task->relationUserids(), 'task');
                if ($dialog) {
                    $task->dialog_id = $dialog->id;
                    $task->save();
                }
            }
        });
        $dialog = $task->dialog_id ? WebSocketDialog::find($task->dialog_id) : null;
        if (!$dialog) {
            throw new ApiException('创建聊天失败');
        }
        $task->pushMsg('dialog');
        return $dialog;
    }

    /**
     * 负责人或指派人
     */
    public static function isReviewer(ProjectTask $task, AiTaskAssignment $row, int $userid): bool
    {
        return $row->userid === $userid || ProjectTaskUser::whereTaskId($task->id)->whereUserid($userid)->whereOwner(1)->exists();
    }

    private static function reviewable(ProjectTask $task, User $user): AiTaskAssignment
    {
        $row = AiTaskAssignment::whereTaskId($task->id)->first();
        if (!$row) {
            throw new ApiException('这个任务没有交给 AI 员工');
        }
        if (!self::isReviewer($task, $row, intval($user->userid))) {
            throw new ApiException('仅任务负责人或指派人可以操作');
        }
        return $row;
    }

    private static function assignable(ProjectTask $task): bool
    {
        return $task->parent_id === 0 && !$task->complete_at && !$task->archived_at && !$task->deleted_at;
    }

    /**
     * 同改任务的权限：有负责人时按项目权限设置，没有负责人时项目成员都能改
     */
    private static function canEdit(ProjectTask $task): bool
    {
        $project = Project::find($task->project_id);
        if (!$project || !ProjectUser::whereProjectId($project->id)->whereUserid(User::userid())->exists()) {
            return false;
        }
        if (!$task->hasOwner()) {
            return true;
        }
        try {
            ProjectPermission::userTaskPermission(Project::userProject($task->project_id), ProjectPermission::TASK_UPDATE, $task);
            return true;
        } catch (ApiException) {
            return false;
        }
    }
}
