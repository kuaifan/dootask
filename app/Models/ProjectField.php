<?php

namespace App\Models;

use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * App\Models\ProjectField
 *
 * @property int $id
 * @property int $project_id 0=全局字段，>0=项目专属字段
 * @property string $name 字段名称
 * @property string $type 字段类型
 * @property string|null $description 字段说明
 * @property array|null $config 类型配置
 * @property mixed $default_value 默认值
 * @property int $is_required 是否必填
 * @property int $show_in_card 看板卡片展示
 * @property int $show_in_table 表格视图展示
 * @property int $sort 排序(ASC)
 * @property int $userid 创建人
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $deleted_at
 */
class ProjectField extends AbstractModel
{
    use SoftDeletes;

    const TYPE_TEXT = 'text';
    const TYPE_TEXTAREA = 'textarea';
    const TYPE_NUMBER = 'number';
    const TYPE_SELECT = 'select';
    const TYPE_MULTI_SELECT = 'multi_select';
    const TYPE_DATE = 'date';
    const TYPE_USER = 'user';
    const TYPE_CHECKBOX = 'checkbox';
    const TYPE_URL = 'url';

    const TYPES = [
        self::TYPE_TEXT,
        self::TYPE_TEXTAREA,
        self::TYPE_NUMBER,
        self::TYPE_SELECT,
        self::TYPE_MULTI_SELECT,
        self::TYPE_DATE,
        self::TYPE_USER,
        self::TYPE_CHECKBOX,
        self::TYPE_URL,
    ];

    const MAX_GLOBAL_FIELDS = 20;
    const MAX_PROJECT_FIELDS = 20;
    const MAX_OPTIONS = 50;

    protected $table = 'project_fields';

    protected $fillable = [
        'project_id',
        'name',
        'type',
        'description',
        'config',
        'default_value',
        'is_required',
        'show_in_card',
        'show_in_table',
        'sort',
        'userid',
    ];

    protected $casts = [
        'project_id' => 'integer',
        'config' => 'array',
        'default_value' => 'json',
        'is_required' => 'integer',
        'show_in_card' => 'integer',
        'show_in_table' => 'integer',
        'sort' => 'integer',
        'userid' => 'integer',
    ];

    protected $hidden = [
        'deleted_at',
    ];

    public function isGlobal(): bool
    {
        return (int)$this->project_id === 0;
    }

    public function values()
    {
        return $this->hasMany(ProjectTaskFieldValue::class, 'field_id', 'id');
    }
}
