<?php

namespace App\Models;

/**
 * App\Models\ProjectFieldSetting
 *
 * @property int $id
 * @property int $project_id 项目ID
 * @property int $field_id 全局字段ID
 * @property int $enabled 1=启用 0=弃用
 * @property int $updated_userid 操作人
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class ProjectFieldSetting extends AbstractModel
{
    protected $table = 'project_field_settings';

    protected $fillable = [
        'project_id',
        'field_id',
        'enabled',
        'updated_userid',
    ];

    protected $casts = [
        'project_id' => 'integer',
        'field_id' => 'integer',
        'enabled' => 'integer',
        'updated_userid' => 'integer',
    ];
}
