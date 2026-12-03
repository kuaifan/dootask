<?php

namespace App\Models;

use App\Module\Base;

/**
 * 项目里的员工：一个项目最多一个，职责用开启人的身份运行
 *
 * @property int $id
 * @property int $project_id
 * @property int $employee_userid 员工的机器人账号
 * @property int $userid 开启人
 * @property array $duties {weekly_report, risk_check, task_complete, answer}
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiProjectEmployee extends AbstractModel
{
    protected $table = 'ai_project_employees';

    protected $casts = [
        'project_id' => 'integer',
        'employee_userid' => 'integer',
        'userid' => 'integer',
    ];

    // 不能用 array cast：updateInstance 已经把数组编码成 JSON
    public function getDutiesAttribute($value): array
    {
        return Base::json2array($value);
    }
}
