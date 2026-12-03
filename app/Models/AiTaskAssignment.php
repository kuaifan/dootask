<?php

namespace App\Models;

/**
 * 交给员工的任务：一个任务同时只交给一个员工，用指派人的身份运行；通过或收回即删除
 *
 * @property int $id
 * @property int $task_id
 * @property int $project_id
 * @property int $employee_userid 员工的机器人账号
 * @property int $userid 指派人
 * @property string $status working | review | help | failed
 * @property int $round
 * @property string $run_id
 * @property int $question_msg_id
 * @property string $error
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiTaskAssignment extends AbstractModel
{
    public const WORKING = 'working';
    public const REVIEW = 'review';
    public const HELP = 'help';
    public const FAILED = 'failed';

    protected $table = 'ai_task_assignments';

    protected $casts = [
        'task_id' => 'integer',
        'project_id' => 'integer',
        'employee_userid' => 'integer',
        'userid' => 'integer',
        'round' => 'integer',
        'question_msg_id' => 'integer',
    ];
}
