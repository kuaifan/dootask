<?php

namespace App\Models;

use App\Module\Base;

/**
 * AI 主动消息和项目职责的运行记录（保留 30 天）
 *
 * @property int $id
 * @property int $userid 成员；项目职责为开启人（有问必答为提问人）
 * @property int $project_id 项目职责的项目，个人的为 0
 * @property string $key
 * @property int $trigger_id 自定义项 ID；有问必答为提问消息 ID
 * @property \Illuminate\Support\Carbon $slot
 * @property string $status pending、running、sent、empty、skipped、failed
 * @property string $reason
 * @property int $degraded
 * @property string $run_id
 * @property int $msg_id
 * @property array $summary
 * @property array $usage
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiTriggerRun extends AbstractModel
{
    public const PENDING = 'pending';
    public const RUNNING = 'running';
    public const SENT = 'sent';
    public const EMPTY = 'empty';
    public const SKIPPED = 'skipped';
    public const FAILED = 'failed';

    protected $table = 'ai_trigger_runs';

    protected $casts = [
        'userid' => 'integer',
        'project_id' => 'integer',
        'trigger_id' => 'integer',
        'degraded' => 'integer',
        'msg_id' => 'integer',
        'slot' => 'datetime',
    ];

    public function getSummaryAttribute($value): array
    {
        return Base::json2array($value);
    }

    public function getUsageAttribute($value): array
    {
        return Base::json2array($value);
    }
}
