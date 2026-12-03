<?php

namespace App\Models;

use App\Module\Base;

/**
 * AI 员工：底层是一个机器人账号，名称和头像以账号为准
 *
 * @property int $id
 * @property int $userid
 * @property string $preset
 * @property string $intro
 * @property array $skills 技能 key，定义在 AI 插件里
 * @property array $model {default: {type, name}, range: "all"|[{type, name}]}，name 为空表示跟随来源的默认模型
 * @property array $scope {users: {type: all|custom, departments, userids}, mention: bool, project: bool, task: bool, mode: 成员最高能选的权限模式 ro|auto|full}
 * @property int $run_limit
 * @property array $run_limit_rules 上限例外 [{departments: int[], userids: int[], limit: int}]，limit 为 0 表示不限
 * @property string|null $instructions
 * @property int $status
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 */
class AiEmployee extends AbstractModel
{
    public const PRESET_ASSISTANT = 'assistant';
    public const PRESET_PROJECT = 'project';
    public const PRESET_RESEARCHER = 'researcher';

    protected $table = 'ai_employees';

    protected $casts = [
        'run_limit' => 'integer',
        'status' => 'integer',
    ];

    // 这几列不能用 array cast：updateInstance 已经把数组编码成 JSON，再 cast 会编码两次
    public function getSkillsAttribute($value): array
    {
        return Base::json2array($value);
    }

    public function getModelAttribute($value): array
    {
        return Base::json2array($value);
    }

    public function getScopeAttribute($value): array
    {
        return Base::json2array($value);
    }

    public function getRunLimitRulesAttribute($value): array
    {
        return Base::json2array($value);
    }

    public function isAssistant(): bool
    {
        return $this->preset === self::PRESET_ASSISTANT;
    }

    /**
     * AI 助手不受停用影响
     *
     * @return bool
     */
    public function isActive(): bool
    {
        return $this->isAssistant() || $this->status === 1;
    }
}
