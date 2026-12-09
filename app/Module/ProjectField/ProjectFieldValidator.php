<?php

namespace App\Module\ProjectField;

use App\Exceptions\ApiException;
use App\Models\ProjectField;
use App\Models\ProjectUser;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Str;

class ProjectFieldValidator
{
    /**
     * 允许的预设字段图标 key（Lucide kebab-case 名称，Web 与 App 两端共用）
     */
    public const ALLOWED_ICONS = [
        // 各字段类型语义默认图标
        'type',
        'align-left',
        'hash',
        'circle-dot',
        'list-checks',
        'calendar',
        'calendar-clock',
        'user-round',
        'square-check',
        'link-2',
        // 常用业务扩展图标
        'sliders-horizontal',
        'file-text',
        'tag',
        'bookmark',
        'flag',
        'star',
        'sparkles',
        'flame',
        'badge-dollar-sign',
        'percent',
        'gauge',
        'bar-chart-3',
        'clock',
        'milestone',
        'layers',
        'shield-check',
        'bug',
        'code-2',
        'users',
        'building-2',
        'briefcase',
        'phone',
        'mail',
        'map-pin',
        'globe',
        'paperclip',
    ];

    /**
     * 规范化字段图标 key（不在白名单中时回退为空字符串，展示时按字段类型使用默认图标）
     *
     * @param mixed $rawIcon
     * @return string
     */
    public static function normalizeIcon($rawIcon): string
    {
        if (!is_scalar($rawIcon)) {
            return '';
        }
        $icon = strtolower(trim((string)$rawIcon));
        return in_array($icon, self::ALLOWED_ICONS, true) ? $icon : '';
    }

    /**
     * 规范化并校验字段配置
     *
     * @param string $type
     * @param mixed $rawConfig
     * @return array
     */
    public static function normalizeConfig(string $type, $rawConfig): array
    {
        $config = is_array($rawConfig) ? $rawConfig : [];
        $icon = self::normalizeIcon($config['icon'] ?? '');

        switch ($type) {
            case ProjectField::TYPE_TEXT:
                $maxLength = isset($config['max_length']) ? intval($config['max_length']) : 200;
                $maxLength = max(1, min(500, $maxLength));
                $placeholder = isset($config['placeholder']) ? mb_substr(trim((string)$config['placeholder']), 0, 100) : '';
                $result = [
                    'max_length' => $maxLength,
                    'placeholder' => $placeholder,
                ];
                break;

            case ProjectField::TYPE_TEXTAREA:
                $maxLength = isset($config['max_length']) ? intval($config['max_length']) : 2000;
                $maxLength = max(1, min(5000, $maxLength));
                $placeholder = isset($config['placeholder']) ? mb_substr(trim((string)$config['placeholder']), 0, 100) : '';
                $result = [
                    'max_length' => $maxLength,
                    'placeholder' => $placeholder,
                ];
                break;

            case ProjectField::TYPE_NUMBER:
                $precision = isset($config['precision']) ? intval($config['precision']) : 0;
                $precision = max(0, min(4, $precision));
                $unit = isset($config['unit']) ? mb_substr(trim((string)$config['unit']), 0, 20) : '';
                $unitPosition = ($config['unit_position'] ?? 'suffix') === 'prefix' ? 'prefix' : 'suffix';
                $min = isset($config['min']) && $config['min'] !== '' && is_numeric($config['min']) ? (float)$config['min'] : null;
                $max = isset($config['max']) && $config['max'] !== '' && is_numeric($config['max']) ? (float)$config['max'] : null;
                if ($min !== null && $max !== null && $min > $max) {
                    throw new ApiException('数字最小值不能大于最大值');
                }
                $result = [
                    'precision' => $precision,
                    'unit' => $unit,
                    'unit_position' => $unitPosition,
                    'min' => $min,
                    'max' => $max,
                ];
                break;

            case ProjectField::TYPE_SELECT:
            case ProjectField::TYPE_MULTI_SELECT:
                $rawOptions = $config['options'] ?? [];
                if (!is_array($rawOptions) || count($rawOptions) === 0) {
                    throw new ApiException('请至少添加一个选项');
                }
                if (count($rawOptions) > ProjectField::MAX_OPTIONS) {
                    throw new ApiException('选项数量不能超过' . ProjectField::MAX_OPTIONS . '个');
                }
                $options = [];
                $usedIds = [];
                $usedLabels = [];
                foreach ($rawOptions as $opt) {
                    if (!is_array($opt)) {
                        continue;
                    }
                    $label = trim((string)($opt['label'] ?? ''));
                    if ($label === '') {
                        throw new ApiException('选项名称不能为空');
                    }
                    if (mb_strlen($label) > 64) {
                        throw new ApiException('选项名称最多64个字符');
                    }
                    $labelKey = mb_strtolower($label);
                    if (isset($usedLabels[$labelKey])) {
                        throw new ApiException("选项名称「{$label}」重复");
                    }
                    $usedLabels[$labelKey] = true;

                    $id = trim((string)($opt['id'] ?? ''));
                    if ($id === '' || isset($usedIds[$id]) || mb_strlen($id) > 32) {
                        $id = 'opt_' . Str::lower(Str::random(8));
                    }
                    $usedIds[$id] = true;

                    $color = isset($opt['color']) ? trim((string)$opt['color']) : '';
                    if ($color !== '' && !preg_match('/^#[0-9a-fA-F]{3,8}$/', $color)) {
                        $color = '';
                    }
                    $options[] = [
                        'id' => $id,
                        'label' => $label,
                        'color' => $color,
                    ];
                }
                if (count($options) === 0) {
                    throw new ApiException('请至少添加一个选项');
                }
                $result = ['options' => $options];
                break;

            case ProjectField::TYPE_DATE:
                $result = [
                    'include_time' => !empty($config['include_time']),
                ];
                break;

            case ProjectField::TYPE_USER:
                $scope = ($config['scope'] ?? 'project') === 'all' ? 'all' : 'project';
                $result = [
                    'multiple' => !empty($config['multiple']),
                    'scope' => $scope,
                ];
                break;

            case ProjectField::TYPE_CHECKBOX:
                $result = [];
                break;

            case ProjectField::TYPE_URL:
                $placeholder = isset($config['placeholder']) ? mb_substr(trim((string)$config['placeholder']), 0, 100) : '';
                $result = [
                    'placeholder' => $placeholder,
                ];
                break;

            default:
                throw new ApiException('不支持的字段类型');
        }

        if ($icon !== '') {
            $result['icon'] = $icon;
        }
        return $result;
    }

    /**
     * 规范化并校验字段默认值（定义保存时）
     *
     * @param string $type
     * @param array $config
     * @param mixed $rawDefault
     * @param int $projectId
     * @return mixed
     */
    public static function normalizeDefaultValue(string $type, array $config, $rawDefault, int $projectId)
    {
        if ($rawDefault === null || $rawDefault === '' || $rawDefault === []) {
            return null;
        }
        if ($type === ProjectField::TYPE_DATE && $rawDefault === 'today') {
            return 'today';
        }
        $field = new ProjectField();
        $field->type = $type;
        $field->name = '默认值';
        $field->config = $config;
        $field->project_id = $projectId;
        // 全局字段或项目字段设置默认值时，如果是成员且 project_id=0，先校验用户存在即可
        $normalized = self::normalizeValue($field, $rawDefault, $projectId, $projectId === 0);
        return $normalized['value'];
    }

    /**
     * 判断规范化值是否为空
     *
     * @param string $type
     * @param mixed $value
     * @return bool
     */
    public static function isEmpty(string $type, $value): bool
    {
        if ($value === null) {
            return true;
        }
        if ($type === ProjectField::TYPE_CHECKBOX) {
            // 复选框 false 不算空值（仅 null 为未设置；但必填时需勾选 true）
            return false;
        }
        if (is_string($value)) {
            return trim($value) === '';
        }
        if (is_array($value)) {
            return count($value) === 0;
        }
        return false;
    }

    /**
     * 判断是否满足必填要求
     *
     * @param ProjectField $field
     * @param mixed $value
     * @return bool
     */
    public static function satisfiesRequired(ProjectField $field, $value): bool
    {
        if (!$field->is_required) {
            return true;
        }
        if ($field->type === ProjectField::TYPE_CHECKBOX) {
            return $value === true;
        }
        return !self::isEmpty($field->type, $value);
    }

    /**
     * 规范化并校验单个任务字段值，同时生成存储索引列
     *
     * @param ProjectField $field
     * @param mixed $rawValue
     * @param int $projectId 任务所在项目ID
     * @param bool $skipProjectMemberCheck 定义全局默认值时跳过项目成员校验
     * @return array{value: mixed, value_text: ?string, value_number: ?string, value_datetime: ?string, empty: bool}
     */
    public static function normalizeValue(ProjectField $field, $rawValue, int $projectId, bool $skipProjectMemberCheck = false): array
    {
        $config = is_array($field->config) ? $field->config : [];
        $type = (string)$field->type;
        $name = (string)$field->name;

        if ($rawValue === null || $rawValue === '' || ($type !== ProjectField::TYPE_CHECKBOX && is_array($rawValue) && count($rawValue) === 0)) {
            return [
                'value' => null,
                'value_text' => null,
                'value_number' => null,
                'value_datetime' => null,
                'empty' => true,
            ];
        }

        switch ($type) {
            case ProjectField::TYPE_TEXT:
                if (!is_scalar($rawValue)) {
                    throw new ApiException("字段「{$name}」格式错误");
                }
                $val = trim((string)$rawValue);
                if ($val === '') {
                    return self::emptyResult();
                }
                $maxLen = intval($config['max_length'] ?? 200);
                if (mb_strlen($val) > $maxLen) {
                    throw new ApiException("字段「{$name}」最多{$maxLen}个字符");
                }
                return [
                    'value' => $val,
                    'value_text' => mb_substr($val, 0, 500),
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_TEXTAREA:
                if (!is_scalar($rawValue)) {
                    throw new ApiException("字段「{$name}」格式错误");
                }
                $val = trim((string)$rawValue);
                if ($val === '') {
                    return self::emptyResult();
                }
                $maxLen = intval($config['max_length'] ?? 2000);
                if (mb_strlen($val) > $maxLen) {
                    throw new ApiException("字段「{$name}」最多{$maxLen}个字符");
                }
                return [
                    'value' => $val,
                    'value_text' => mb_substr($val, 0, 500),
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_NUMBER:
                if (!is_numeric($rawValue)) {
                    throw new ApiException("字段「{$name}」必须为数字");
                }
                $precision = intval($config['precision'] ?? 0);
                $num = round((float)$rawValue, $precision);
                if (isset($config['min']) && $config['min'] !== null && $num < (float)$config['min']) {
                    throw new ApiException("字段「{$name}」不能小于{$config['min']}");
                }
                if (isset($config['max']) && $config['max'] !== null && $num > (float)$config['max']) {
                    throw new ApiException("字段「{$name}」不能大于{$config['max']}");
                }
                return [
                    'value' => $precision === 0 ? (int)$num : $num,
                    'value_text' => (string)$num,
                    'value_number' => number_format($num, 4, '.', ''),
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_SELECT:
                if (!is_scalar($rawValue)) {
                    throw new ApiException("字段「{$name}」格式错误");
                }
                $val = trim((string)$rawValue);
                if ($val === '') {
                    return self::emptyResult();
                }
                $optionMap = self::optionMap($config);
                if (!isset($optionMap[$val])) {
                    throw new ApiException("字段「{$name}」选项无效");
                }
                return [
                    'value' => $val,
                    'value_text' => $val,
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_MULTI_SELECT:
                $list = is_array($rawValue) ? $rawValue : [$rawValue];
                $optionMap = self::optionMap($config);
                $valid = [];
                foreach ($list as $item) {
                    if (!is_scalar($item)) {
                        continue;
                    }
                    $id = trim((string)$item);
                    if ($id === '') {
                        continue;
                    }
                    if (!isset($optionMap[$id])) {
                        throw new ApiException("字段「{$name}」包含无效选项");
                    }
                    if (!in_array($id, $valid, true)) {
                        $valid[] = $id;
                    }
                }
                if (count($valid) === 0) {
                    return self::emptyResult();
                }
                return [
                    'value' => $valid,
                    'value_text' => mb_substr(implode(',', $valid), 0, 500),
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_DATE:
                if (!is_scalar($rawValue)) {
                    throw new ApiException("字段「{$name}」日期格式错误");
                }
                $str = trim((string)$rawValue);
                if ($str === '') {
                    return self::emptyResult();
                }
                try {
                    $dt = Carbon::parse($str);
                } catch (\Throwable $e) {
                    throw new ApiException("字段「{$name}」日期格式错误");
                }
                $includeTime = !empty($config['include_time']);
                $formatted = $includeTime ? $dt->format('Y-m-d H:i') : $dt->format('Y-m-d');
                return [
                    'value' => $formatted,
                    'value_text' => $formatted,
                    'value_number' => null,
                    'value_datetime' => $dt->format('Y-m-d H:i:s'),
                    'empty' => false,
                ];

            case ProjectField::TYPE_USER:
                $list = is_array($rawValue) ? $rawValue : [$rawValue];
                $ids = [];
                foreach ($list as $item) {
                    $uid = intval($item);
                    if ($uid > 0 && !in_array($uid, $ids, true)) {
                        $ids[] = $uid;
                    }
                }
                if (count($ids) === 0) {
                    return self::emptyResult();
                }
                if (empty($config['multiple']) && count($ids) > 1) {
                    $ids = [$ids[0]];
                }
                if (count($ids) > 20) {
                    throw new ApiException("字段「{$name}」最多选择20名成员");
                }
                $scope = $config['scope'] ?? 'project';
                if (!$skipProjectMemberCheck && $scope === 'project' && $projectId > 0) {
                    $projectMembers = ProjectUser::whereProjectId($projectId)->whereIn('userid', $ids)->pluck('userid')->map(fn($v) => (int)$v)->toArray();
                    $ids = array_values(array_intersect($ids, $projectMembers));
                    if (count($ids) === 0) {
                        throw new ApiException("字段「{$name}」所选成员不在当前项目中");
                    }
                } else {
                    $existing = User::whereIn('userid', $ids)->pluck('userid')->map(fn($v) => (int)$v)->toArray();
                    $ids = array_values(array_intersect($ids, $existing));
                    if (count($ids) === 0) {
                        throw new ApiException("字段「{$name}」所选成员无效");
                    }
                }
                return [
                    'value' => $ids,
                    'value_text' => implode(',', $ids),
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_CHECKBOX:
                if (is_bool($rawValue)) {
                    $bool = $rawValue;
                } elseif (is_numeric($rawValue)) {
                    $bool = intval($rawValue) !== 0;
                } elseif (is_string($rawValue)) {
                    $lower = strtolower(trim($rawValue));
                    if (in_array($lower, ['true', '1', 'yes'], true)) {
                        $bool = true;
                    } elseif (in_array($lower, ['false', '0', 'no'], true)) {
                        $bool = false;
                    } else {
                        throw new ApiException("字段「{$name}」格式错误");
                    }
                } else {
                    throw new ApiException("字段「{$name}」格式错误");
                }
                return [
                    'value' => $bool,
                    'value_text' => $bool ? '1' : '0',
                    'value_number' => $bool ? '1.0000' : '0.0000',
                    'value_datetime' => null,
                    'empty' => false,
                ];

            case ProjectField::TYPE_URL:
                if (!is_scalar($rawValue)) {
                    throw new ApiException("字段「{$name}」格式错误");
                }
                $val = trim((string)$rawValue);
                if ($val === '') {
                    return self::emptyResult();
                }
                if (mb_strlen($val) > 1000 || !preg_match('/^https?:\/\/\S+$/i', $val)) {
                    throw new ApiException("字段「{$name}」请输入有效的 http(s) 链接");
                }
                return [
                    'value' => $val,
                    'value_text' => mb_substr($val, 0, 500),
                    'value_number' => null,
                    'value_datetime' => null,
                    'empty' => false,
                ];

            default:
                throw new ApiException('不支持的字段类型');
        }
    }

    /**
     * 解析字段在特定项目下的实际默认值（处理 date='today' 和 user 项目成员过滤）
     *
     * @param ProjectField $field
     * @param int $projectId
     * @return mixed
     */
    public static function resolveDefaultValue(ProjectField $field, int $projectId)
    {
        $raw = $field->default_value;
        if ($raw === null || $raw === '' || $raw === []) {
            return null;
        }
        $config = is_array($field->config) ? $field->config : [];

        if ($field->type === ProjectField::TYPE_DATE && $raw === 'today') {
            $now = Carbon::now();
            return !empty($config['include_time']) ? $now->format('Y-m-d H:i') : $now->format('Y-m-d');
        }

        if ($field->type === ProjectField::TYPE_USER) {
            $ids = array_values(array_unique(array_filter(array_map('intval', is_array($raw) ? $raw : [$raw]))));
            if (count($ids) === 0) {
                return null;
            }
            if (($config['scope'] ?? 'project') === 'project' && $projectId > 0) {
                $members = ProjectUser::whereProjectId($projectId)->whereIn('userid', $ids)->pluck('userid')->map(fn($v) => (int)$v)->toArray();
                $ids = array_values(array_intersect($ids, $members));
            }
            if (empty($config['multiple']) && count($ids) > 1) {
                $ids = [$ids[0]];
            }
            return count($ids) > 0 ? $ids : null;
        }

        if ($field->type === ProjectField::TYPE_SELECT) {
            $map = self::optionMap($config);
            return (is_scalar($raw) && isset($map[(string)$raw])) ? (string)$raw : null;
        }

        if ($field->type === ProjectField::TYPE_MULTI_SELECT) {
            $map = self::optionMap($config);
            $valid = [];
            foreach (is_array($raw) ? $raw : [$raw] as $id) {
                if (is_scalar($id) && isset($map[(string)$id]) && !in_array((string)$id, $valid, true)) {
                    $valid[] = (string)$id;
                }
            }
            return count($valid) > 0 ? $valid : null;
        }

        return $raw;
    }

    /**
     * 格式化为人类可读文本（动态日志与丢弃提示用）
     *
     * @param ProjectField $field
     * @param mixed $value
     * @return string
     */
    public static function formatDisplayText(ProjectField $field, $value): string
    {
        if (self::isEmpty($field->type, $value)) {
            return '空';
        }
        $config = is_array($field->config) ? $field->config : [];

        switch ($field->type) {
            case ProjectField::TYPE_NUMBER:
                $precision = intval($config['precision'] ?? 0);
                $numText = is_numeric($value) ? number_format((float)$value, $precision, '.', '') : (string)$value;
                $unit = (string)($config['unit'] ?? '');
                if ($unit === '') {
                    return $numText;
                }
                return ($config['unit_position'] ?? 'suffix') === 'prefix' ? "{$unit}{$numText}" : "{$numText}{$unit}";

            case ProjectField::TYPE_SELECT:
                $map = self::optionMap($config);
                return $map[(string)$value]['label'] ?? (string)$value;

            case ProjectField::TYPE_MULTI_SELECT:
                $map = self::optionMap($config);
                $labels = [];
                foreach (is_array($value) ? $value : [$value] as $id) {
                    $labels[] = $map[(string)$id]['label'] ?? (string)$id;
                }
                return implode('、', $labels);

            case ProjectField::TYPE_USER:
                $ids = array_values(array_filter(array_map('intval', is_array($value) ? $value : [$value])));
                if (count($ids) === 0) {
                    return '空';
                }
                $names = User::whereIn('userid', $ids)->pluck('nickname', 'userid')->toArray();
                $labels = [];
                foreach ($ids as $id) {
                    $labels[] = (string)($names[$id] ?? "#{$id}");
                }
                return implode('、', $labels);

            case ProjectField::TYPE_CHECKBOX:
                return $value ? '是' : '否';

            default:
                return mb_substr((string)$value, 0, 120);
        }
    }

    /**
     * 选项 ID 映射表
     *
     * @param array $config
     * @return array<string, array{id: string, label: string, color: string}>
     */
    public static function optionMap(array $config): array
    {
        $map = [];
        foreach ($config['options'] ?? [] as $opt) {
            if (is_array($opt) && isset($opt['id'])) {
                $map[(string)$opt['id']] = [
                    'id' => (string)$opt['id'],
                    'label' => (string)($opt['label'] ?? ''),
                    'color' => (string)($opt['color'] ?? ''),
                ];
            }
        }
        return $map;
    }

    private static function emptyResult(): array
    {
        return [
            'value' => null,
            'value_text' => null,
            'value_number' => null,
            'value_datetime' => null,
            'empty' => true,
        ];
    }
}
