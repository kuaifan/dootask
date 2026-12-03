<?php

namespace App\Models;

use App\Module\Base;

/**
 * AI 主动消息：成员改过的内置项、自定义项；key = all 表示暂停全部
 *
 * @property int $id
 * @property int $userid
 * @property string $key
 * @property int $enabled
 * @property string $title
 * @property string|null $prompt
 * @property array $schedule {repeat: daily|workday|weekly, days: int[], time: "HH:mm"}
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiTrigger extends AbstractModel
{
    protected $table = 'ai_triggers';

    protected $casts = [
        'userid' => 'integer',
        'enabled' => 'integer',
    ];

    // 不能用 array cast：updateInstance 已经把数组编码成 JSON
    public function getScheduleAttribute($value): array
    {
        return Base::json2array($value);
    }
}
