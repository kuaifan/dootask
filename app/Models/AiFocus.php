<?php

namespace App\Models;

use App\Module\Base;

/**
 * 用户的关注：重点项目、重点的人、本周目标（goals_week 不是本周一时目标视为已清空）
 *
 * @property int $id
 * @property int $userid
 * @property array $projects
 * @property array $users
 * @property array $goals
 * @property string|null $goals_week
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiFocus extends AbstractModel
{
    protected $table = 'ai_focus';

    protected $casts = [
        'userid' => 'integer',
    ];

    // 不能用 array cast：updateInstance 已经把数组编码成 JSON
    public function getProjectsAttribute($value): array
    {
        return array_values(array_map('intval', Base::json2array($value)));
    }

    public function getUsersAttribute($value): array
    {
        return array_values(array_map('intval', Base::json2array($value)));
    }

    public function getGoalsAttribute($value): array
    {
        return array_values(array_map('strval', Base::json2array($value)));
    }
}
