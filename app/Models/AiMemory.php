<?php

namespace App\Models;

/**
 * AI 记下的用户偏好 / 事实：只有本人能看，所有员工共用
 *
 * @property int $id
 * @property int $userid
 * @property string $content
 * @property int $employee 记下的员工（机器人 userid）
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiMemory extends AbstractModel
{
    protected $table = 'ai_memories';

    protected $casts = [
        'userid' => 'integer',
        'employee' => 'integer',
    ];
}
