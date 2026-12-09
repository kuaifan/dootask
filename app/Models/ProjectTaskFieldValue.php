<?php

namespace App\Models;

/**
 * App\Models\ProjectTaskFieldValue
 *
 * @property int $id
 * @property int $project_id 项目ID
 * @property int $task_id 任务ID
 * @property int $field_id 字段ID
 * @property mixed $value_json 规范化值
 * @property string|null $value_text 文本索引列
 * @property string|null $value_number 数字索引列
 * @property \Illuminate\Support\Carbon|null $value_datetime 日期索引列
 * @property int $updated_userid 更新人
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class ProjectTaskFieldValue extends AbstractModel
{
    protected $table = 'project_task_field_values';

    protected $fillable = [
        'project_id',
        'task_id',
        'field_id',
        'value_json',
        'value_text',
        'value_number',
        'value_datetime',
        'updated_userid',
    ];

    protected $casts = [
        'project_id' => 'integer',
        'task_id' => 'integer',
        'field_id' => 'integer',
        'value_json' => 'json',
        'value_datetime' => 'datetime',
        'updated_userid' => 'integer',
    ];

    public function field()
    {
        return $this->belongsTo(ProjectField::class, 'field_id', 'id');
    }

    public function task()
    {
        return $this->belongsTo(ProjectTask::class, 'task_id', 'id');
    }
}
