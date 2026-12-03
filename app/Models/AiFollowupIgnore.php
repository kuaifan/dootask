<?php

namespace App\Models;

/**
 * AI 主动消息「跟进我派出的事」里点了「不用管」的任务
 *
 * @property int $id
 * @property int $userid
 * @property int $task_id
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiFollowupIgnore extends AbstractModel
{
    protected $table = 'ai_followup_ignores';

    protected $casts = [
        'userid' => 'integer',
        'task_id' => 'integer',
    ];
}
