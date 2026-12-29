<?php

namespace App\Module\ProjectField;

use App\Exceptions\ApiException;
use App\Models\AbstractModel;
use App\Models\Project;
use App\Models\ProjectField;
use App\Models\ProjectFieldSetting;
use App\Models\ProjectPermission;
use App\Models\ProjectTask;
use App\Models\ProjectTaskFieldValue;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\UserDepartment;
use App\Module\Apps;
use App\Module\Base;
use App\Tasks\ManticoreSyncTask;
use Carbon\Carbon;
use Hhxsv5\LaravelS\Swoole\Task\Task as SwooleTask;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ProjectFieldService
{
    /**
     * 获取全局字段或指定项目的字段定义列表
     *
     * @param int $projectId 0=仅全局字段；>0=全局字段 + 项目专属字段
     * @param bool $includeDisabled 是否包含项目已弃用的全局字段
     * @return array<int, array<string, mixed>>
     */
    public static function listFields(int $projectId, bool $includeDisabled = false): array
    {
        $globalFields = ProjectField::where('project_id', 0)
            ->orderBy('sort')
            ->orderBy('id')
            ->get();

        $allFieldIds = $globalFields->pluck('id')->all();
        if ($projectId <= 0) {
            $usedMap = self::fieldIdsWithValues($allFieldIds);
            return $globalFields->map(fn(ProjectField $field) => self::formatFieldItem($field, true, false, isset($usedMap[(int)$field->id])))->values()->all();
        }

        $settings = ProjectFieldSetting::where('project_id', $projectId)
            ->pluck('enabled', 'field_id')
            ->toArray();

        $projectFields = ProjectField::where('project_id', $projectId)
            ->orderBy('sort')
            ->orderBy('id')
            ->get();

        $usedMap = self::fieldIdsWithValues(array_merge($allFieldIds, $projectFields->pluck('id')->all()));

        $items = [];
        foreach ($globalFields as $field) {
            $enabled = !array_key_exists($field->id, $settings) || (int)$settings[$field->id] === 1;
            if (!$includeDisabled && !$enabled) {
                continue;
            }
            $items[] = self::formatFieldItem($field, $enabled, true, isset($usedMap[(int)$field->id]));
        }

        foreach ($projectFields as $field) {
            $items[] = self::formatFieldItem($field, true, false, isset($usedMap[(int)$field->id]));
        }

        return $items;
    }

    /**
     * 获取项目当前有效（已启用）的字段模型集合，按 field_id 索引
     *
     * @param int $projectId
     * @return Collection<int, ProjectField>
     */
    public static function activeFieldModels(int $projectId): Collection
    {
        $disabledGlobalIds = ProjectFieldSetting::where('project_id', $projectId)
            ->where('enabled', 0)
            ->pluck('field_id')
            ->map(fn($v) => (int)$v)
            ->all();

        $query = ProjectField::whereIn('project_id', [0, $projectId])
            ->orderByRaw('CASE WHEN project_id = 0 THEN 0 ELSE 1 END')
            ->orderBy('sort')
            ->orderBy('id');

        if (count($disabledGlobalIds) > 0) {
            $query->whereNotIn('id', $disabledGlobalIds);
        }

        return $query->get()->keyBy('id');
    }

    /**
     * 批量获取多个项目的有效字段 ID 集合（用于任务列表过滤无效/已弃用字段值）
     *
     * @param int[] $projectIds
     * @return array<int, array<int, bool>> [project_id => [field_id => true]]
     */
    public static function activeFieldIdMapForProjects(array $projectIds): array
    {
        $projectIds = array_values(array_unique(array_filter(array_map('intval', $projectIds))));
        if (count($projectIds) === 0) {
            return [];
        }

        $allFields = ProjectField::whereIn('project_id', array_merge([0], $projectIds))
            ->get(['id', 'project_id']);

        $globalIds = [];
        $projectOwnIds = [];
        foreach ($allFields as $field) {
            if ((int)$field->project_id === 0) {
                $globalIds[] = (int)$field->id;
            } else {
                $projectOwnIds[(int)$field->project_id][] = (int)$field->id;
            }
        }

        $disabledByProject = [];
        if (count($globalIds) > 0) {
            $settings = ProjectFieldSetting::whereIn('project_id', $projectIds)
                ->where('enabled', 0)
                ->get(['project_id', 'field_id']);
            foreach ($settings as $setting) {
                $disabledByProject[(int)$setting->project_id][(int)$setting->field_id] = true;
            }
        }

        $result = [];
        foreach ($projectIds as $pid) {
            $allowed = [];
            foreach ($globalIds as $gid) {
                if (empty($disabledByProject[$pid][$gid])) {
                    $allowed[$gid] = true;
                }
            }
            foreach ($projectOwnIds[$pid] ?? [] as $fid) {
                $allowed[$fid] = true;
            }
            $result[$pid] = $allowed;
        }
        return $result;
    }

    /**
     * 将单条任务的 taskFieldValues 格式化为精简 custom_fields 映射
     *
     * @param ProjectTask $task
     * @param array<int, bool>|null $allowedFieldIds
     * @return array<string, mixed>
     */
    public static function formatTaskCustomFields(ProjectTask $task, ?array $allowedFieldIds = null): array
    {
        if ((int)$task->parent_id > 0) {
            return [];
        }
        if ($allowedFieldIds === null) {
            $map = self::activeFieldIdMapForProjects([(int)$task->project_id]);
            $allowedFieldIds = $map[(int)$task->project_id] ?? [];
        }
        $values = $task->relationLoaded('taskFieldValues')
            ? $task->taskFieldValues
            : ProjectTaskFieldValue::where('task_id', $task->id)->get();

        $out = [];
        foreach ($values as $row) {
            $fid = (int)$row->field_id;
            if (!isset($allowedFieldIds[$fid])) {
                continue;
            }
            if ($row->value_json !== null) {
                $out[(string)$fid] = $row->value_json;
            }
        }
        return $out;
    }

    /**
     * 批量为任务数组附加 custom_fields（供 task__lists 等接口调用）
     *
     * @param array<int, array<string, mixed>> $taskArrays
     * @return array<int, array<string, mixed>>
     */
    public static function attachCustomFieldsToTaskArrays(array $taskArrays): array
    {
        if (count($taskArrays) === 0) {
            return $taskArrays;
        }
        $taskIds = [];
        $projectIds = [];
        foreach ($taskArrays as $item) {
            if (intval($item['parent_id'] ?? 0) === 0 && intval($item['id'] ?? 0) > 0) {
                $taskIds[] = intval($item['id']);
                if (intval($item['project_id'] ?? 0) > 0) {
                    $projectIds[] = intval($item['project_id']);
                }
            }
        }
        if (count($taskIds) === 0) {
            return $taskArrays;
        }

        $allowedMap = self::activeFieldIdMapForProjects($projectIds);
        $rows = ProjectTaskFieldValue::whereIn('task_id', $taskIds)->get(['task_id', 'field_id', 'value_json']);
        $byTask = [];
        foreach ($rows as $row) {
            $byTask[(int)$row->task_id][] = $row;
        }

        foreach ($taskArrays as &$item) {
            $tid = intval($item['id'] ?? 0);
            $pid = intval($item['project_id'] ?? 0);
            if (intval($item['parent_id'] ?? 0) > 0) {
                $item['custom_fields'] = (object)[];
                continue;
            }
            $allowed = $allowedMap[$pid] ?? [];
            $fields = [];
            foreach ($byTask[$tid] ?? [] as $row) {
                $fid = (int)$row->field_id;
                if (isset($allowed[$fid]) && $row->value_json !== null) {
                    $fields[(string)$fid] = $row->value_json;
                }
            }
            $item['custom_fields'] = count($fields) > 0 ? $fields : (object)[];
            unset($item['task_field_values']);
        }
        unset($item);

        return $taskArrays;
    }

    /**
     * 新增或编辑字段定义
     *
     * @param User $user
     * @param array<string, mixed> $input
     * @return array<string, mixed>
     */
    public static function saveField(User $user, array $input): array
    {
        $id = intval($input['id'] ?? 0);
        $projectId = intval($input['project_id'] ?? 0);

        if ($id > 0) {
            $field = ProjectField::find($id);
            if (!$field) {
                throw new ApiException('字段不存在');
            }
            $projectId = (int)$field->project_id;
        } else {
            $field = null;
        }

        // 权限检查
        if ($projectId === 0) {
            $user->identity('admin');
        } else {
            Project::userProject($projectId, true, true);
        }

        $name = trim((string)($input['name'] ?? ''));
        if ($name === '') {
            throw new ApiException('字段名称不能为空');
        }
        if (mb_strlen($name) > 64) {
            throw new ApiException('字段名称最多64个字符');
        }

        $type = trim((string)($input['type'] ?? ''));
        if (!in_array($type, ProjectField::TYPES, true)) {
            throw new ApiException('不支持的字段类型');
        }

        // 编辑时，若该字段已有任务数据则禁止更改类型
        if ($field && $field->type !== $type) {
            $hasValues = ProjectTaskFieldValue::where('field_id', $field->id)
                ->whereNotNull('value_json')
                ->exists();
            if ($hasValues) {
                throw new ApiException('该字段已有任务数据，不可修改字段类型');
            }
        }

        // 数量上限检查（仅新建）
        if (!$field) {
            $max = $projectId === 0 ? ProjectField::MAX_GLOBAL_FIELDS : ProjectField::MAX_PROJECT_FIELDS;
            $count = ProjectField::where('project_id', $projectId)->count();
            if ($count >= $max) {
                throw new ApiException($projectId === 0 ? "全局自定义字段最多创建{$max}个" : "单个项目自定义字段最多创建{$max}个");
            }
        }

        // 重名校验
        self::assertUniqueName($projectId, $name, $field?->id ?? 0);

        $description = isset($input['description']) ? mb_substr(trim((string)$input['description']), 0, 255) : null;
        if ($description === '') {
            $description = null;
        }
        $config = ProjectFieldValidator::normalizeConfig($type, $input['config'] ?? []);
        $defaultValue = ProjectFieldValidator::normalizeDefaultValue($type, $config, $input['default_value'] ?? null, $projectId);

        $isRequired = !empty($input['is_required']) ? 1 : 0;
        $showInCard = !empty($input['show_in_card']) ? 1 : 0;
        $showInTable = array_key_exists('show_in_table', $input) ? (!empty($input['show_in_table']) ? 1 : 0) : 1;

        if ($field) {
            $field->name = $name;
            $field->type = $type;
            $field->description = $description;
            $field->config = $config;
            $field->default_value = $defaultValue;
            $field->is_required = $isRequired;
            $field->show_in_card = $showInCard;
            $field->show_in_table = $showInTable;
            $field->save();
        } else {
            $maxSort = (int)ProjectField::where('project_id', $projectId)->max('sort');
            $field = ProjectField::fillInstance([
                'project_id' => $projectId,
                'name' => $name,
                'type' => $type,
                'description' => $description,
                'config' => $config,
                'default_value' => $defaultValue,
                'is_required' => $isRequired,
                'show_in_card' => $showInCard,
                'show_in_table' => $showInTable,
                'sort' => $maxSort + 1,
                'userid' => $user->userid,
            ]);
            $field->save();
        }

        return self::formatFieldItem($field, true, false);
    }

    /**
     * 调整字段排序（全局字段或本项目专属字段）
     *
     * @param User $user
     * @param int $projectId
     * @param int[] $ids
     */
    public static function sortFields(User $user, int $projectId, array $ids): void
    {
        if ($projectId === 0) {
            $user->identity('admin');
        } else {
            Project::userProject($projectId, true, true);
        }

        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (count($ids) === 0) {
            return;
        }

        $fields = ProjectField::where('project_id', $projectId)
            ->whereIn('id', $ids)
            ->get()
            ->keyBy('id');

        AbstractModel::transaction(function () use ($ids, $fields) {
            $sort = 1;
            foreach ($ids as $id) {
                if (isset($fields[$id])) {
                    $fields[$id]->sort = $sort++;
                    $fields[$id]->save();
                }
            }
        });
    }

    /**
     * 查询字段使用情况（删除确认展示）
     *
     * @param User $user
     * @param int $fieldId
     * @return array{task_count: int, project_count: int}
     */
    public static function fieldUsage(User $user, int $fieldId): array
    {
        $field = ProjectField::find($fieldId);
        if (!$field) {
            throw new ApiException('字段不存在');
        }
        if ($field->isGlobal()) {
            $user->identity('admin');
        } else {
            Project::userProject((int)$field->project_id, true, true);
        }

        $taskCount = ProjectTaskFieldValue::where('field_id', $field->id)
            ->whereNotNull('value_json')
            ->count();

        $projectCount = ProjectTaskFieldValue::where('field_id', $field->id)
            ->whereNotNull('value_json')
            ->distinct('project_id')
            ->count('project_id');

        return [
            'task_count' => $taskCount,
            'project_count' => $projectCount,
        ];
    }

    /**
     * 软删除字段定义
     *
     * @param User $user
     * @param int $fieldId
     */
    public static function deleteField(User $user, int $fieldId): void
    {
        $field = ProjectField::find($fieldId);
        if (!$field) {
            throw new ApiException('字段不存在');
        }
        if ($field->isGlobal()) {
            $user->identity('admin');
        } else {
            Project::userProject((int)$field->project_id, true, true);
        }
        $field->delete();
    }

    /**
     * 项目内启用或弃用全局字段
     *
     * @param User $user
     * @param int $projectId
     * @param int $fieldId
     * @param bool $enabled
     * @return array{field_id: int, enabled: bool}
     */
    public static function toggleGlobalField(User $user, int $projectId, int $fieldId, bool $enabled): array
    {
        if ($projectId <= 0) {
            throw new ApiException('参数错误');
        }
        Project::userProject($projectId, true, true);

        $field = ProjectField::where('id', $fieldId)->where('project_id', 0)->first();
        if (!$field) {
            throw new ApiException('全局字段不存在');
        }

        // 重新启用时，检查是否与当前项目已有专属字段重名
        if ($enabled) {
            $conflict = ProjectField::where('project_id', $projectId)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower($field->name)])
                ->exists();
            if ($conflict) {
                throw new ApiException("项目中已存在同名字段「{$field->name}」，请先修改项目字段名称后再启用");
            }
        }

        $setting = ProjectFieldSetting::where('project_id', $projectId)
            ->where('field_id', $fieldId)
            ->first();

        if ($setting) {
            $setting->enabled = $enabled ? 1 : 0;
            $setting->updated_userid = $user->userid;
            $setting->save();
        } else {
            $setting = ProjectFieldSetting::createInstance([
                'project_id' => $projectId,
                'field_id' => $fieldId,
                'enabled' => $enabled ? 1 : 0,
                'updated_userid' => $user->userid,
            ]);
            $setting->save();
        }

        return [
            'field_id' => $fieldId,
            'enabled' => $enabled,
        ];
    }

    /**
     * 更新单个或多个任务自定义字段值（任务详情原地编辑）
     *
     * @param User $user
     * @param int $taskId
     * @param array<int|string, mixed> $values
     * @param bool $checkAccess 是否校验任务可见性与 TASK_UPDATE 权限（默认 true；入口已校验权限并提交主更新时可传 false）
     * @return array{task_id: int, custom_fields: array<string, mixed>|object}
     */
    public static function saveTaskValues(User $user, int $taskId, array $values, bool $checkAccess = true): array
    {
        $task = ProjectTask::userTask($taskId, true, true, [], $checkAccess);
        if ((int)$task->parent_id > 0) {
            throw new ApiException('子任务不支持自定义字段');
        }
        if ($checkAccess) {
            $project = Project::userProject((int)$task->project_id);
            ProjectPermission::userTaskPermission($project, ProjectPermission::TASK_UPDATE, $task);
        }

        $activeFields = self::activeFieldModels((int)$task->project_id);
        $existingRows = ProjectTaskFieldValue::where('task_id', $task->id)->get()->keyBy('field_id');
        $byName = [];
        foreach ($activeFields as $fid => $f) {
            $byName[mb_strtolower(trim((string)$f->name))] = (int)$fid;
        }

        $changes = [];
        AbstractModel::transaction(function () use ($user, $task, $values, $activeFields, $existingRows, $byName, &$changes) {
            foreach ($values as $rawKey => $rawValue) {
                $fieldId = (is_int($rawKey) || (is_string($rawKey) && ctype_digit($rawKey)))
                    ? intval($rawKey)
                    : ($byName[mb_strtolower(trim((string)$rawKey))] ?? 0);
                if ($fieldId <= 0 || !isset($activeFields[$fieldId])) {
                    throw new ApiException('字段不存在或已弃用');
                }
                /** @var ProjectField $field */
                $field = $activeFields[$fieldId];
                $rawValue = self::resolveOptionLabelsToIds($field, $rawValue);
                $normalized = ProjectFieldValidator::normalizeValue($field, $rawValue, (int)$task->project_id);
                if (!ProjectFieldValidator::satisfiesRequired($field, $normalized['value'])) {
                    throw new ApiException("字段「{$field->name}」为必填项");
                }

                $oldValue = isset($existingRows[$fieldId]) ? $existingRows[$fieldId]->value_json : null;
                $newValue = $normalized['value'];
                if (self::valuesEqual($oldValue, $newValue)) {
                    continue;
                }

                self::upsertFieldValue($task, $field, $normalized, $user->userid, $existingRows[$fieldId] ?? null);
                $changes[] = [
                    'field_id' => $field->id,
                    'field_name' => $field->name,
                    'old' => ProjectFieldValidator::formatDisplayText($field, $oldValue),
                    'new' => ProjectFieldValidator::formatDisplayText($field, $newValue),
                ];
            }

            if (count($changes) > 0) {
                $task->updated_at = Carbon::now();
                $task->save();
                foreach ($changes as $change) {
                    $task->addLog("将自定义字段「{$change['field_name']}」从「{$change['old']}」修改为「{$change['new']}」", [
                        'custom_field' => $change,
                    ]);
                }
            }
        });

        $task->unsetRelation('taskFieldValues');
        $customFields = self::formatTaskCustomFields($task, array_fill_keys($activeFields->keys()->map(fn($v) => (int)$v)->all(), true));

        if (count($changes) > 0) {
            $task->pushMsg('update', [
                'id' => (int)$task->id,
                'parent_id' => (int)$task->parent_id,
                'project_id' => (int)$task->project_id,
                'column_id' => (int)$task->column_id,
                'dialog_id' => (int)$task->dialog_id,
                'visibility' => (int)$task->visibility,
                'custom_fields' => count($customFields) > 0 ? $customFields : (object)[],
                'updated_at' => $task->updated_at?->toDateTimeString(),
            ]);
            self::syncTaskSearchIndex($task);
        }

        return [
            'task_id' => (int)$task->id,
            'custom_fields' => count($customFields) > 0 ? $customFields : (object)[],
        ];
    }

    /**
     * 新建任务时初始化自定义字段值（填默认值 + 校验必填）
     *
     * @param ProjectTask $task
     * @param mixed $inputValues
     * @param int $userid
     */
    public static function initializeForNewTask(ProjectTask $task, $inputValues, int $userid): void
    {
        if ((int)$task->parent_id > 0) {
            return;
        }
        $activeFields = self::activeFieldModels((int)$task->project_id);
        if ($activeFields->isEmpty()) {
            return;
        }
        $inputMap = self::resolveInputMapForFields($activeFields, is_array($inputValues) ? $inputValues : []);

        foreach ($activeFields as $fieldId => $field) {
            $hasExplicit = array_key_exists($fieldId, $inputMap);
            $raw = $hasExplicit
                ? $inputMap[$fieldId]
                : ProjectFieldValidator::resolveDefaultValue($field, (int)$task->project_id);

            $normalized = ProjectFieldValidator::normalizeValue($field, $raw, (int)$task->project_id);
            if (!ProjectFieldValidator::satisfiesRequired($field, $normalized['value'])) {
                throw new ApiException("请填写必填字段「{$field->name}」");
            }
            if (!$normalized['empty']) {
                self::upsertFieldValue($task, $field, $normalized, $userid, null);
                $written = true;
            }
        }
        if (!empty($written)) {
            self::syncTaskSearchIndex($task);
        }
    }

    /**
     * 跨项目移动 / 复制前预检
     *
     * @param User $user
     * @param int $taskId
     * @param int $targetProjectId
     * @return array{kept: array<int, array<string, mixed>>, dropped: array<int, array<string, mixed>>, added: array<int, array<string, mixed>>}
     */
    public static function buildMovePreview(User $user, int $taskId, int $targetProjectId): array
    {
        $task = ProjectTask::userTask($taskId);
        $sourceProject = Project::userProject((int)$task->project_id);
        ProjectPermission::userTaskPermission($sourceProject, ProjectPermission::TASK_MOVE, $task);
        Project::userProject($targetProjectId);

        if ((int)$task->parent_id > 0 || (int)$task->project_id === $targetProjectId) {
            return ['kept' => [], 'dropped' => [], 'added' => []];
        }

        $sourceFields = self::activeFieldModels((int)$task->project_id);
        $targetFields = self::activeFieldModels($targetProjectId);
        $existingValues = ProjectTaskFieldValue::where('task_id', $task->id)->get()->keyBy('field_id');
        $targetMemberIds = ProjectUser::whereProjectId($targetProjectId)->pluck('userid')->map(fn($v) => (int)$v)->all();

        $kept = [];
        $dropped = [];
        $added = [];

        // 检查源项目有值的字段：保留 or 丢弃
        foreach ($sourceFields as $fieldId => $field) {
            $row = $existingValues[$fieldId] ?? null;
            $val = $row?->value_json;
            $isEmpty = ProjectFieldValidator::isEmpty($field->type, $val);

            if (isset($targetFields[$fieldId])) {
                if (!$isEmpty) {
                    $filteredOutUsers = [];
                    $keptValue = $val;
                    if ($field->type === ProjectField::TYPE_USER && (($field->config['scope'] ?? 'project') === 'project')) {
                        $ids = array_values(array_filter(array_map('intval', is_array($val) ? $val : [$val])));
                        $keptIds = array_values(array_intersect($ids, $targetMemberIds));
                        $filteredOutUsers = array_values(array_diff($ids, $keptIds));
                        $keptValue = count($keptIds) > 0 ? $keptIds : null;
                    }
                    $kept[] = [
                        'field_id' => (int)$field->id,
                        'name' => $field->name,
                        'type' => $field->type,
                        'value' => $keptValue,
                        'display' => ProjectFieldValidator::formatDisplayText($field, $keptValue),
                        'filtered_user_ids' => $filteredOutUsers,
                        'needs_refill' => (bool)$field->is_required && !ProjectFieldValidator::satisfiesRequired($field, $keptValue),
                        'field' => self::formatFieldItem($field, true, true),
                    ];
                }
            } else {
                // 源有值，目标无此字段或已弃用 -> 将被丢弃
                if (!$isEmpty) {
                    $dropped[] = [
                        'field_id' => (int)$field->id,
                        'name' => $field->name,
                        'type' => $field->type,
                        'scope' => $field->isGlobal() ? 'global' : 'project',
                        'value' => $val,
                        'display' => ProjectFieldValidator::formatDisplayText($field, $val),
                    ];
                }
            }
        }

        // 检查目标项目新增字段（源项目未启用或属于目标项目专属）
        foreach ($targetFields as $fieldId => $field) {
            $existingVal = isset($sourceFields[$fieldId]) && isset($existingValues[$fieldId])
                ? $existingValues[$fieldId]->value_json
                : null;
            $hadInSource = isset($sourceFields[$fieldId]) && !ProjectFieldValidator::isEmpty($field->type, $existingVal);
            if ($hadInSource) {
                continue;
            }
            $defaultResolved = ProjectFieldValidator::resolveDefaultValue($field, $targetProjectId);
            $hasDefault = !ProjectFieldValidator::isEmpty($field->type, $defaultResolved);
            $needsInput = (bool)$field->is_required && !ProjectFieldValidator::satisfiesRequired($field, $defaultResolved);

            // 仅返回目标新增字段（源项目里原本没有的，或者源项目为空但目标必填的）
            if (!isset($sourceFields[$fieldId]) || $needsInput || $hasDefault) {
                $added[] = [
                    'field_id' => (int)$field->id,
                    'field' => self::formatFieldItem($field, true, $field->isGlobal()),
                    'default_value' => $defaultResolved,
                    'default_display' => $hasDefault ? ProjectFieldValidator::formatDisplayText($field, $defaultResolved) : '',
                    'has_default' => $hasDefault,
                    'is_required' => (bool)$field->is_required,
                    'needs_input' => $needsInput,
                ];
            }
        }

        return [
            'kept' => $kept,
            'dropped' => $dropped,
            'added' => $added,
        ];
    }

    /**
     * 跨项目移动时同步自定义字段值（在 moveTask 事务内调用）
     *
     * @param ProjectTask $task
     * @param int $sourceProjectId
     * @param int $targetProjectId
     * @param mixed $inputValues
     * @param int $userid
     */
    public static function migrateOnMove(ProjectTask $task, int $sourceProjectId, int $targetProjectId, $inputValues, int $userid): void
    {
        if ((int)$task->parent_id > 0 || $sourceProjectId === $targetProjectId) {
            return;
        }

        $sourceFields = self::activeFieldModels($sourceProjectId);
        $targetFields = self::activeFieldModels($targetProjectId);
        $existingRows = ProjectTaskFieldValue::where('task_id', $task->id)->get()->keyBy('field_id');
        $targetMemberIds = ProjectUser::whereProjectId($targetProjectId)->pluck('userid')->map(fn($v) => (int)$v)->all();
        $inputMap = self::resolveInputMapForFields($targetFields, $inputValues);

        $droppedLogs = [];
        $missingRequired = [];

        // 1. 删除不在目标项目有效字段中的历史值（记录丢弃快照）
        foreach ($existingRows as $fieldId => $row) {
            if (!isset($targetFields[$fieldId])) {
                if (isset($sourceFields[$fieldId]) && !ProjectFieldValidator::isEmpty($sourceFields[$fieldId]->type, $row->value_json)) {
                    $field = $sourceFields[$fieldId];
                    $droppedLogs[] = [
                        'field_id' => (int)$field->id,
                        'field_name' => $field->name,
                        'value' => ProjectFieldValidator::formatDisplayText($field, $row->value_json),
                    ];
                }
                $row->delete();
            }
        }

        // 2. 处理目标项目每个有效字段：保留 / 成员过滤 / 默认值回填 / 弹窗补填
        foreach ($targetFields as $fieldId => $field) {
            $existingRow = $existingRows[$fieldId] ?? null;
            $hasExplicit = array_key_exists($fieldId, $inputMap);

            if ($hasExplicit) {
                $raw = $inputMap[$fieldId];
            } elseif ($existingRow && !ProjectFieldValidator::isEmpty($field->type, $existingRow->value_json)) {
                $raw = $existingRow->value_json;
                if ($field->type === ProjectField::TYPE_USER && (($field->config['scope'] ?? 'project') === 'project')) {
                    $ids = array_values(array_filter(array_map('intval', is_array($raw) ? $raw : [$raw])));
                    $filtered = array_values(array_intersect($ids, $targetMemberIds));
                    $raw = count($filtered) > 0 ? $filtered : null;
                }
            } else {
                $raw = ProjectFieldValidator::resolveDefaultValue($field, $targetProjectId);
            }

            $normalized = ProjectFieldValidator::normalizeValue($field, $raw, $targetProjectId);
            if (!ProjectFieldValidator::satisfiesRequired($field, $normalized['value'])) {
                $missingItem = [
                    'field_id' => (int)$field->id,
                    'name' => $field->name,
                    'type' => $field->type,
                ];
                if (in_array($field->type, [ProjectField::TYPE_SELECT, ProjectField::TYPE_MULTI_SELECT], true)) {
                    $missingItem['options'] = array_values(array_map(
                        static fn(array $opt) => $opt['label'] ?? '',
                        is_array($field->config['options'] ?? null) ? $field->config['options'] : []
                    ));
                }
                $missingRequired[] = $missingItem;
                continue;
            }

            if ($normalized['empty']) {
                if ($existingRow) {
                    $existingRow->delete();
                }
            } else {
                self::upsertFieldValue($task, $field, $normalized, $userid, $existingRow, $targetProjectId);
            }
        }

        if (count($missingRequired) > 0) {
            throw new ApiException(
                '请填写目标项目的必填自定义字段',
                ['missing_fields' => $missingRequired],
                103
            );
        }

        if (count($droppedLogs) > 0) {
            $summary = implode('、', array_map(fn($item) => "{$item['field_name']}({$item['value']})", $droppedLogs));
            $task->addLog("跨项目移动丢弃自定义字段：{$summary}", [
                'dropped_custom_fields' => $droppedLogs,
            ]);
        }

        $task->unsetRelation('taskFieldValues');
        self::syncTaskSearchIndex($task);
    }

    /**
     * 复制任务时处理自定义字段值（支持同项目复制与跨项目复制）
     *
     * @param ProjectTask $sourceTask
     * @param ProjectTask $targetTask
     * @param int $targetProjectId
     * @param mixed $inputValues
     * @param int $userid
     */
    public static function copyForTask(ProjectTask $sourceTask, ProjectTask $targetTask, int $targetProjectId, $inputValues, int $userid): void
    {
        if ((int)$targetTask->parent_id > 0) {
            return;
        }

        $sourceRows = ProjectTaskFieldValue::where('task_id', $sourceTask->id)->get()->keyBy('field_id');

        // 同项目复制（或循环任务）：原样复制有效字段值，不阻塞
        if ((int)$sourceTask->project_id === $targetProjectId && empty($inputValues)) {
            $activeFields = self::activeFieldModels($targetProjectId);
            foreach ($sourceRows as $fieldId => $row) {
                if (!isset($activeFields[$fieldId]) || $row->value_json === null) {
                    continue;
                }
                ProjectTaskFieldValue::fillInstance([
                    'project_id' => $targetProjectId,
                    'task_id' => $targetTask->id,
                    'field_id' => $fieldId,
                    'value_json' => $row->value_json,
                    'value_text' => $row->value_text,
                    'value_number' => $row->value_number,
                    'value_datetime' => $row->value_datetime,
                    'updated_userid' => $userid,
                ])->save();
            }
            if ($sourceRows->isNotEmpty()) {
                self::syncTaskSearchIndex($targetTask);
            }
            return;
        }

        // 跨项目复制：复用与移动相同的保留 / 成员过滤 / 默认值 / 必填校验规则
        $targetFields = self::activeFieldModels($targetProjectId);
        $targetMemberIds = ProjectUser::whereProjectId($targetProjectId)->pluck('userid')->map(fn($v) => (int)$v)->all();
        $inputMap = self::resolveInputMapForFields($targetFields, $inputValues);
        $missingRequired = [];

        foreach ($targetFields as $fieldId => $field) {
            $sourceRow = $sourceRows[$fieldId] ?? null;
            $hasExplicit = array_key_exists($fieldId, $inputMap);

            if ($hasExplicit) {
                $raw = $inputMap[$fieldId];
            } elseif ($sourceRow && !ProjectFieldValidator::isEmpty($field->type, $sourceRow->value_json)) {
                $raw = $sourceRow->value_json;
                if ($field->type === ProjectField::TYPE_USER && (($field->config['scope'] ?? 'project') === 'project')) {
                    $ids = array_values(array_filter(array_map('intval', is_array($raw) ? $raw : [$raw])));
                    $filtered = array_values(array_intersect($ids, $targetMemberIds));
                    $raw = count($filtered) > 0 ? $filtered : null;
                }
            } else {
                $raw = ProjectFieldValidator::resolveDefaultValue($field, $targetProjectId);
            }

            $normalized = ProjectFieldValidator::normalizeValue($field, $raw, $targetProjectId);
            if (!ProjectFieldValidator::satisfiesRequired($field, $normalized['value'])) {
                $missingItem = [
                    'field_id' => (int)$field->id,
                    'name' => $field->name,
                    'type' => $field->type,
                ];
                if (in_array($field->type, [ProjectField::TYPE_SELECT, ProjectField::TYPE_MULTI_SELECT], true)) {
                    $missingItem['options'] = array_values(array_map(
                        static fn(array $opt) => $opt['label'] ?? '',
                        is_array($field->config['options'] ?? null) ? $field->config['options'] : []
                    ));
                }
                $missingRequired[] = $missingItem;
                continue;
            }

            if (!$normalized['empty']) {
                self::upsertFieldValue($targetTask, $field, $normalized, $userid, null, $targetProjectId);
            }
        }

        if (count($missingRequired) > 0) {
            throw new ApiException(
                '请填写目标项目的必填自定义字段',
                ['missing_fields' => $missingRequired],
                103
            );
        }
        self::syncTaskSearchIndex($targetTask);
    }

    /**
     * 校验项目读取权限（兼容部门负责人只读视角）
     *
     * @param User $user
     * @param int $projectId
     */
    public static function assertCanViewProjectFields(User $user, int $projectId): void
    {
        if ($projectId <= 0) {
            return;
        }
        $departmentView = UserDepartment::ownerViewContext($user, true);
        if (!UserDepartment::isDepartmentReadonlyProject($departmentView, $projectId)) {
            Project::userProject($projectId, null);
        }
    }

    /**
     * 格式化字段定义输出
     *
     * @param ProjectField $field
     * @param bool $enabled
     * @param bool $readonly
     * @return array<string, mixed>
     */
    private static function formatFieldItem(ProjectField $field, bool $enabled, bool $readonly, ?bool $hasValues = null): array
    {
        if ($hasValues === null) {
            $hasValues = ProjectTaskFieldValue::where('field_id', $field->id)
                ->whereNotNull('value_json')
                ->exists();
        }

        return [
            'id' => (int)$field->id,
            'project_id' => (int)$field->project_id,
            'scope' => $field->isGlobal() ? 'global' : 'project',
            'name' => (string)$field->name,
            'type' => (string)$field->type,
            'description' => $field->description,
            'config' => is_array($field->config) ? $field->config : [],
            'default_value' => $field->default_value,
            'is_required' => (bool)$field->is_required,
            'show_in_card' => (bool)$field->show_in_card,
            'show_in_table' => (bool)$field->show_in_table,
            'sort' => (int)$field->sort,
            'userid' => (int)$field->userid,
            'enabled' => $enabled,
            'readonly' => $readonly,
            'has_values' => $hasValues,
            'created_at' => $field->created_at?->toDateTimeString(),
        ];
    }

    private static function assertUniqueName(int $projectId, string $name, int $ignoreId): void
    {
        $lower = mb_strtolower($name);
        $query = ProjectField::where('project_id', $projectId)
            ->whereRaw('LOWER(name) = ?', [$lower]);
        if ($ignoreId > 0) {
            $query->where('id', '!=', $ignoreId);
        }
        if ($query->exists()) {
            throw new ApiException("字段名称「{$name}」已存在");
        }

        // 项目字段不可与该项目启用的全局字段重名
        if ($projectId > 0) {
            $disabledGlobalIds = ProjectFieldSetting::where('project_id', $projectId)
                ->where('enabled', 0)
                ->pluck('field_id')
                ->all();
            $globalQuery = ProjectField::where('project_id', 0)
                ->whereRaw('LOWER(name) = ?', [$lower]);
            if (count($disabledGlobalIds) > 0) {
                $globalQuery->whereNotIn('id', $disabledGlobalIds);
            }
            if ($globalQuery->exists()) {
                throw new ApiException("字段名称「{$name}」与全局字段重名");
            }
        }
    }

    /**
     * @param mixed $inputValues
     * @return array<int, mixed>
     */
    private static function normalizeInputMap($inputValues): array
    {
        if (!is_array($inputValues)) {
            return [];
        }
        $out = [];
        foreach ($inputValues as $key => $val) {
            $fid = intval($key);
            if ($fid > 0) {
                $out[$fid] = $val;
            }
        }
        return $out;
    }

    /**
     * @param ProjectTask $task
     * @param ProjectField $field
     * @param array{value: mixed, value_text: ?string, value_number: ?string, value_datetime: ?string, empty: bool} $normalized
     * @param int $userid
     * @param ProjectTaskFieldValue|null $existingRow
     * @param int|null $overrideProjectId
     */
    private static function upsertFieldValue(
        ProjectTask $task,
        ProjectField $field,
        array $normalized,
        int $userid,
        ?ProjectTaskFieldValue $existingRow,
        ?int $overrideProjectId = null
    ): void {
        if ($normalized['empty']) {
            if ($existingRow) {
                $existingRow->delete();
            }
            return;
        }
        $pid = $overrideProjectId ?? (int)$task->project_id;
        if ($existingRow) {
            $existingRow->project_id = $pid;
            $existingRow->value_json = $normalized['value'];
            $existingRow->value_text = $normalized['value_text'];
            $existingRow->value_number = $normalized['value_number'];
            $existingRow->value_datetime = $normalized['value_datetime'];
            $existingRow->updated_userid = $userid;
            $existingRow->save();
        } else {
            ProjectTaskFieldValue::fillInstance([
                'project_id' => $pid,
                'task_id' => (int)$task->id,
                'field_id' => (int)$field->id,
                'value_json' => $normalized['value'],
                'value_text' => $normalized['value_text'],
                'value_number' => $normalized['value_number'],
                'value_datetime' => $normalized['value_datetime'],
                'updated_userid' => $userid,
            ])->save();
        }
    }

    /**
     * 批量查询有非空值的字段 ID 集合
     *
     * @param int[] $fieldIds
     * @return array<int, bool>
     */
    private static function fieldIdsWithValues(array $fieldIds): array
    {
        $fieldIds = array_values(array_unique(array_filter(array_map('intval', $fieldIds))));
        if (count($fieldIds) === 0) {
            return [];
        }
        $rows = ProjectTaskFieldValue::whereIn('field_id', $fieldIds)
            ->whereNotNull('value_json')
            ->distinct()
            ->pluck('field_id')
            ->all();
        $map = [];
        foreach ($rows as $id) {
            $map[(int)$id] = true;
        }
        return $map;
    }

    /**
     * 规范化并校验任务模板中预填的自定义字段值
     *
     * @param int $projectId
     * @param mixed $raw
     * @return array<string, mixed>|null
     */
    public static function normalizeTemplateCustomFields(int $projectId, $raw): ?array
    {
        if (!is_array($raw) || count($raw) === 0) {
            return null;
        }
        $activeFields = self::activeFieldModels($projectId);
        $clean = [];
        foreach ($raw as $fieldIdKey => $val) {
            $fid = intval($fieldIdKey);
            /** @var ProjectField|null $field */
            $field = $activeFields->get($fid);
            if (!$field) {
                continue;
            }
            if ($val === null || $val === '' || $val === []) {
                continue;
            }
            if ($field->type === ProjectField::TYPE_DATE && $val === 'today') {
                $clean[(string)$fid] = 'today';
                continue;
            }
            $normalized = ProjectFieldValidator::normalizeValue($field, $val, $projectId, false);
            if (!$normalized['empty']) {
                $clean[(string)$fid] = $normalized['value'];
            }
        }
        return count($clean) > 0 ? $clean : null;
    }

    /**
     * 将 1 起始的列序号转换为 Excel 列字母（1->A, 17->Q, 27->AA）
     */
    public static function excelColumnLetter(int $columnCount): string
    {
        $n = max(1, $columnCount);
        $letter = '';
        while ($n > 0) {
            $rem = ($n - 1) % 26;
            $letter = chr(65 + $rem) . $letter;
            $n = intdiv($n - 1, 26);
        }
        return $letter;
    }

    /**
     * 构建任务导出所需的自定义字段列上下文（批量查定义、项目名、成员昵称，避免 N+1）
     *
     * @param int[] $projectIds 本次导出涉及的项目 ID
     * @param array<int, array<int, mixed>> $taskValuesMap [task_id => [field_id => value_json]]
     * @return array{
     *     columns: array<int, ProjectField>,
     *     headings: string[],
     *     activeIdMap: array<int, array<int, bool>>,
     *     userMap: array<int, string>
     * }
     */
    public static function buildExportContext(array $projectIds, array $taskValuesMap): array
    {
        $projectIds = array_values(array_unique(array_filter(array_map('intval', $projectIds))));
        if (count($projectIds) === 0) {
            return ['columns' => [], 'headings' => [], 'activeIdMap' => [], 'userMap' => []];
        }

        $activeIdMap = self::activeFieldIdMapForProjects($projectIds);
        $enabledFieldIds = [];
        foreach ($activeIdMap as $fieldMap) {
            foreach ($fieldMap as $fid => $flag) {
                if ($flag) {
                    $enabledFieldIds[$fid] = true;
                }
            }
        }
        if (count($enabledFieldIds) === 0) {
            return ['columns' => [], 'headings' => [], 'activeIdMap' => $activeIdMap, 'userMap' => []];
        }

        $fields = ProjectField::whereIn('id', array_keys($enabledFieldIds))
            ->orderByRaw('CASE WHEN project_id = 0 THEN 0 ELSE 1 END')
            ->orderBy('project_id')
            ->orderBy('sort')
            ->orderBy('id')
            ->get();

        // 统计各字段名称出现次数，仅同名冲突的项目专属字段附加「(项目名)」消歧
        $nameCount = [];
        $projectFieldPids = [];
        foreach ($fields as $field) {
            $nameCount[$field->name] = ($nameCount[$field->name] ?? 0) + 1;
            if ((int)$field->project_id > 0) {
                $projectFieldPids[] = (int)$field->project_id;
            }
        }
        $projectNames = count($projectFieldPids) > 0
            ? Project::whereIn('id', array_unique($projectFieldPids))->pluck('name', 'id')->toArray()
            : [];

        $columns = [];
        $headings = [];
        $userFieldIds = [];
        foreach ($fields as $field) {
            $columns[] = $field;
            $label = Base::filterEmoji((string)$field->name);
            if (($nameCount[$field->name] ?? 0) > 1 && (int)$field->project_id > 0) {
                $pName = Base::filterEmoji((string)($projectNames[(int)$field->project_id] ?? ''));
                if ($pName !== '') {
                    $label .= " ({$pName})";
                }
            }
            $headings[] = $label;
            if ($field->type === ProjectField::TYPE_USER) {
                $userFieldIds[(int)$field->id] = true;
            }
        }

        $userIds = [];
        if (count($userFieldIds) > 0) {
            foreach ($taskValuesMap as $fieldVals) {
                foreach ($fieldVals as $fid => $val) {
                    if (isset($userFieldIds[(int)$fid]) && is_array($val)) {
                        foreach ($val as $uid) {
                            if (intval($uid) > 0) {
                                $userIds[intval($uid)] = true;
                            }
                        }
                    }
                }
            }
        }
        $userMap = count($userIds) > 0
            ? User::whereIn('userid', array_keys($userIds))->pluck('nickname', 'userid')->toArray()
            : [];

        return [
            'columns' => $columns,
            'headings' => $headings,
            'activeIdMap' => $activeIdMap,
            'userMap' => $userMap,
        ];
    }

    /**
     * 按导出上下文格式化单条任务的自定义字段单元格列表
     *
     * @param int $projectId
     * @param int $parentId
     * @param array<int, mixed> $values [field_id => value_json]
     * @param array{columns: array<int, ProjectField>, activeIdMap: array<int, array<int, bool>>, userMap: array<int, string>} $context
     * @param callable(string): string $translate
     * @return string[]
     */
    public static function formatExportCells(int $projectId, int $parentId, array $values, array $context, callable $translate): array
    {
        $cells = [];
        $allowed = $parentId > 0 ? [] : ($context['activeIdMap'][$projectId] ?? []);
        foreach ($context['columns'] as $field) {
            $fid = (int)$field->id;
            if (!isset($allowed[$fid]) || !array_key_exists($fid, $values)) {
                $cells[] = '-';
                continue;
            }
            $val = $values[$fid];
            if (ProjectFieldValidator::isEmpty($field->type, $val)) {
                $cells[] = '-';
                continue;
            }
            $cells[] = self::formatSingleExportValue($field, $val, $context['userMap'], $translate);
        }
        return $cells;
    }

    /**
     * 格式化单个导出单元格值（不截断长文本，并复用预加载用户映射）
     *
     * @param ProjectField $field
     * @param mixed $value
     * @param array<int, string> $userMap
     * @param callable(string): string $translate
     */
    private static function formatSingleExportValue(ProjectField $field, $value, array $userMap, callable $translate): string
    {
        switch ($field->type) {
            case ProjectField::TYPE_CHECKBOX:
                return $translate($value ? '是' : '否');

            case ProjectField::TYPE_USER:
                $ids = array_values(array_filter(array_map('intval', is_array($value) ? $value : [$value])));
                if (count($ids) === 0) {
                    return '-';
                }
                $labels = [];
                foreach ($ids as $uid) {
                    $labels[] = Base::filterEmoji((string)($userMap[$uid] ?? "#{$uid}"));
                }
                return implode(', ', $labels);

            case ProjectField::TYPE_NUMBER:
            case ProjectField::TYPE_SELECT:
            case ProjectField::TYPE_MULTI_SELECT:
                return Base::filterEmoji(ProjectFieldValidator::formatDisplayText($field, $value));

            default:
                $text = trim((string)$value);
                return $text === '' ? '-' : Base::filterEmoji(mb_substr($text, 0, 2000));
        }
    }

    /**
     * 为单个任务构建供 AI 助手 / AI 员工阅读的结构化自定义字段摘要
     *
     * @param ProjectTask $task
     * @return array<int, array<string, mixed>>
     */
    public static function buildReadableSummaryForTask(ProjectTask $task): array
    {
        if ((int)$task->parent_id > 0 || (int)$task->project_id <= 0) {
            return [];
        }
        $activeFields = self::activeFieldModels((int)$task->project_id);
        if ($activeFields->isEmpty()) {
            return [];
        }
        $rows = ProjectTaskFieldValue::where('task_id', $task->id)->get()->keyBy('field_id');
        $userIds = [];
        foreach ($activeFields as $fid => $field) {
            $row = $rows->get($fid);
            if ($field->type === ProjectField::TYPE_USER && $row && is_array($row->value_json)) {
                foreach ($row->value_json as $uid) {
                    if (intval($uid) > 0) {
                        $userIds[intval($uid)] = true;
                    }
                }
            }
        }
        $userMap = count($userIds) > 0
            ? User::whereIn('userid', array_keys($userIds))->pluck('nickname', 'userid')->toArray()
            : [];

        $summary = [];
        foreach ($activeFields as $fid => $field) {
            $row = $rows->get($fid);
            $val = $row ? $row->value_json : null;
            $empty = ProjectFieldValidator::isEmpty($field->type, $val);
            $display = $empty ? '' : self::formatSingleExportValue($field, $val, $userMap, static fn(string $s): string => $s);
            $item = [
                'field_id' => (int)$field->id,
                'name' => $field->name,
                'type' => $field->type,
                'required' => (bool)$field->is_required,
                'value' => $empty ? null : $val,
                'display' => $display === '-' ? '' : $display,
            ];
            if ($field->type === ProjectField::TYPE_SELECT || $field->type === ProjectField::TYPE_MULTI_SELECT) {
                $item['options'] = array_values(array_map(
                    static fn(array $opt) => ['id' => $opt['id'], 'label' => $opt['label']],
                    ProjectFieldValidator::optionMap(is_array($field->config) ? $field->config : [])
                ));
            }
            $summary[] = $item;
        }
        return $summary;
    }

    /**
     * 将自定义字段入参（支持 field_id 或字段名，以及单/多选选项文案）解析为 [field_id => value]
     *
     * @param Collection<int, ProjectField> $activeFields
     * @param array<mixed, mixed> $raw
     * @return array<int, mixed>
     */
    public static function resolveInputMapForFields(Collection $activeFields, array $raw): array
    {
        if (count($raw) === 0) {
            return [];
        }
        $byName = [];
        foreach ($activeFields as $fid => $field) {
            $byName[mb_strtolower(trim((string)$field->name))] = (int)$fid;
        }
        $out = [];
        foreach ($raw as $key => $val) {
            $fid = 0;
            if (is_int($key) || (is_string($key) && ctype_digit($key))) {
                $fid = (int)$key;
            } elseif (is_string($key)) {
                $fid = $byName[mb_strtolower(trim($key))] ?? 0;
            }
            if ($fid <= 0) {
                continue;
            }
            /** @var ProjectField|null $field */
            $field = $activeFields->get($fid);
            if ($field) {
                $val = self::resolveOptionLabelsToIds($field, $val);
            }
            $out[$fid] = $val;
        }
        return $out;
    }

    /**
     * 若调用方（如 AI 工具）对单选/多选字段传入了选项文案而非 opt_xxxx ID，自动映射为选项 ID
     *
     * @param ProjectField $field
     * @param mixed $value
     * @return mixed
     */
    private static function resolveOptionLabelsToIds(ProjectField $field, $value)
    {
        if ($field->type !== ProjectField::TYPE_SELECT && $field->type !== ProjectField::TYPE_MULTI_SELECT) {
            return $value;
        }
        if ($value === null || $value === '' || $value === []) {
            return $value;
        }
        $optMap = ProjectFieldValidator::optionMap(is_array($field->config) ? $field->config : []);
        $labelToId = [];
        foreach ($optMap as $optId => $opt) {
            $labelToId[mb_strtolower(trim($opt['label']))] = $optId;
        }
        $resolveOne = static function ($item) use ($optMap, $labelToId) {
            if (!is_scalar($item)) {
                return $item;
            }
            $str = trim((string)$item);
            if (isset($optMap[$str])) {
                return $str;
            }
            return $labelToId[mb_strtolower($str)] ?? $str;
        };
        if ($field->type === ProjectField::TYPE_SELECT) {
            return $resolveOne($value);
        }
        $items = is_array($value) ? $value : [$value];
        return array_values(array_map($resolveOne, $items));
    }

    /**
     * 在任务列表查询上应用自定义字段筛选条件（供 task__lists / AI 工具筛选）
     *
     * @param \Illuminate\Database\Eloquent\Builder $builder
     * @param int $projectId
     * @param mixed $rawFilters JSON 字符串或 [fieldIdOrName => cond]
     */
    public static function applyListFilters($builder, int $projectId, $rawFilters): void
    {
        if (is_string($rawFilters) && trim($rawFilters) !== '') {
            $rawFilters = Base::json2array($rawFilters);
        }
        if (!is_array($rawFilters) || count($rawFilters) === 0) {
            return;
        }

        $activeFields = $projectId > 0
            ? self::activeFieldModels($projectId)
            : ProjectField::where('project_id', 0)->get()->keyBy('id');
        if ($activeFields->isEmpty()) {
            return;
        }

        $filters = self::resolveInputMapForFields($activeFields, $rawFilters);
        if (count($filters) === 0) {
            return;
        }

        $builder->where('project_tasks.parent_id', 0);

        foreach ($filters as $fid => $cond) {
            /** @var ProjectField|null $field */
            $field = $activeFields->get($fid);
            if (!$field || $cond === null || $cond === '' || $cond === []) {
                continue;
            }

            if ($field->type === ProjectField::TYPE_CHECKBOX) {
                $wantTrue = is_bool($cond) ? $cond : in_array(strtolower((string)$cond), ['1', 'true', 'yes', '是'], true);
                if ($wantTrue) {
                    $builder->whereExists(function ($q) use ($fid) {
                        $q->selectRaw('1')
                            ->from('project_task_field_values as ptfv')
                            ->whereColumn('ptfv.task_id', 'project_tasks.id')
                            ->where('ptfv.field_id', $fid)
                            ->whereRaw('ptfv.value_json = CAST(? AS JSON)', ['true']);
                    });
                } else {
                    $builder->whereNotExists(function ($q) use ($fid) {
                        $q->selectRaw('1')
                            ->from('project_task_field_values as ptfv')
                            ->whereColumn('ptfv.task_id', 'project_tasks.id')
                            ->where('ptfv.field_id', $fid)
                            ->whereRaw('ptfv.value_json = CAST(? AS JSON)', ['true']);
                    });
                }
                continue;
            }

            $builder->whereExists(function ($q) use ($fid, $field, $cond) {
                $q->selectRaw('1')
                    ->from('project_task_field_values as ptfv')
                    ->whereColumn('ptfv.task_id', 'project_tasks.id')
                    ->where('ptfv.field_id', $fid);

                switch ($field->type) {
                    case ProjectField::TYPE_SELECT:
                        $vals = array_values(array_filter(array_map('strval', is_array($cond) ? $cond : [$cond]), fn($s) => $s !== ''));
                        if (count($vals) > 0) {
                            $q->whereIn('ptfv.value_text', $vals);
                        }
                        break;

                    case ProjectField::TYPE_MULTI_SELECT:
                        $vals = array_values(array_filter(array_map('strval', is_array($cond) ? $cond : [$cond]), fn($s) => $s !== ''));
                        if (count($vals) > 0) {
                            $q->where(function ($sub) use ($vals) {
                                foreach ($vals as $v) {
                                    $sub->orWhereRaw('JSON_CONTAINS(ptfv.value_json, ?)', [json_encode($v, JSON_UNESCAPED_UNICODE)]);
                                }
                            });
                        }
                        break;

                    case ProjectField::TYPE_USER:
                        $ids = array_values(array_filter(array_map('intval', is_array($cond) ? $cond : [$cond]), fn($n) => $n > 0));
                        if (count($ids) > 0) {
                            $q->where(function ($sub) use ($ids) {
                                foreach ($ids as $uid) {
                                    $sub->orWhereRaw('JSON_CONTAINS(ptfv.value_json, ?)', [json_encode($uid)]);
                                }
                            });
                        }
                        break;

                    case ProjectField::TYPE_NUMBER:
                        if (is_array($cond)) {
                            if (isset($cond['min']) && is_numeric($cond['min'])) {
                                $q->where('ptfv.value_number', '>=', (float)$cond['min']);
                            }
                            if (isset($cond['max']) && is_numeric($cond['max'])) {
                                $q->where('ptfv.value_number', '<=', (float)$cond['max']);
                            }
                        } elseif (is_numeric($cond)) {
                            $q->where('ptfv.value_number', '=', (float)$cond);
                        }
                        break;

                    case ProjectField::TYPE_DATE:
                        if (is_array($cond)) {
                            $start = $cond['start'] ?? ($cond[0] ?? null);
                            $end = $cond['end'] ?? ($cond[1] ?? null);
                            if (is_string($start) && $start !== '') {
                                $q->where('ptfv.value_datetime', '>=', Carbon::parse($start)->startOfDay());
                            }
                            if (is_string($end) && $end !== '') {
                                $q->where('ptfv.value_datetime', '<=', Carbon::parse($end)->endOfDay());
                            }
                        } elseif (is_string($cond)) {
                            $q->whereBetween('ptfv.value_datetime', [
                                Carbon::parse($cond)->startOfDay(),
                                Carbon::parse($cond)->endOfDay(),
                            ]);
                        }
                        break;

                    default:
                        $keyword = trim((string)$cond);
                        if ($keyword !== '') {
                            $q->where('ptfv.value_text', 'like', '%' . $keyword . '%');
                        }
                        break;
                }
            });
        }
    }

    /**
     * 事务提交后异步触发单个任务的 Manticore 搜索索引重建（绕过 10s 去重，确保自定义字段值落库后立即入索引）
     */
    public static function syncTaskSearchIndex(ProjectTask $task): void
    {
        $taskId = (int)$task->id;
        if ($taskId <= 0 || !app()->bound('swoole') || !Apps::isInstalled('search')) {
            return;
        }
        DB::afterCommit(static function () use ($taskId) {
            try {
                SwooleTask::deliver(new ManticoreSyncTask('task_sync', ['id' => $taskId]));
            } catch (\Throwable) {
            }
        });
    }

    /**
     * 批量构建任务的自定义字段可搜索文本映射（供 ManticoreTask 索引使用，无 N+1）
     *
     * @param iterable<ProjectTask> $tasks
     * @return array<int, string> [task_id => "字段名: 值\n..."]
     */
    public static function buildSearchableTextMap(iterable $tasks): array
    {
        $taskList = [];
        $projectIds = [];
        foreach ($tasks as $task) {
            if ((int)$task->parent_id === 0 && (int)$task->id > 0 && (int)$task->project_id > 0) {
                $taskList[(int)$task->id] = (int)$task->project_id;
                $projectIds[(int)$task->project_id] = true;
            }
        }
        if (count($taskList) === 0) {
            return [];
        }

        $rows = ProjectTaskFieldValue::whereIn('task_id', array_keys($taskList))
            ->whereNotNull('value_json')
            ->get(['task_id', 'field_id', 'value_json']);
        if ($rows->isEmpty()) {
            return [];
        }

        $activeIdMap = self::activeFieldIdMapForProjects(array_keys($projectIds));
        $fieldIds = $rows->pluck('field_id')->map(fn($v) => (int)$v)->unique()->all();
        $fields = ProjectField::whereIn('id', $fieldIds)
            ->orderByRaw('CASE WHEN project_id = 0 THEN 0 ELSE 1 END')
            ->orderBy('sort')
            ->orderBy('id')
            ->get()
            ->keyBy('id');

        $userIds = [];
        $byTask = [];
        foreach ($rows as $row) {
            $tid = (int)$row->task_id;
            $fid = (int)$row->field_id;
            $pid = $taskList[$tid] ?? 0;
            if (empty($activeIdMap[$pid][$fid])) {
                continue;
            }
            /** @var ProjectField|null $field */
            $field = $fields->get($fid);
            if (!$field) {
                continue;
            }
            $byTask[$tid][$fid] = $row->value_json;
            if ($field->type === ProjectField::TYPE_USER && is_array($row->value_json)) {
                foreach ($row->value_json as $uid) {
                    if (intval($uid) > 0) {
                        $userIds[intval($uid)] = true;
                    }
                }
            }
        }

        $userMap = count($userIds) > 0
            ? User::whereIn('userid', array_keys($userIds))->pluck('nickname', 'userid')->toArray()
            : [];

        $out = [];
        foreach ($byTask as $tid => $valMap) {
            $lines = [];
            foreach ($fields as $fid => $field) {
                if (!array_key_exists((int)$fid, $valMap)) {
                    continue;
                }
                $val = $valMap[(int)$fid];
                if (ProjectFieldValidator::isEmpty($field->type, $val)) {
                    continue;
                }
                // 复选框仅勾选为 true 时纳入索引，避免未勾选也被字段名误召回
                if ($field->type === ProjectField::TYPE_CHECKBOX) {
                    if ($val === true) {
                        $lines[] = "{$field->name}: 是";
                    }
                    continue;
                }
                $text = self::formatSingleExportValue($field, $val, $userMap, static fn(string $s): string => $s);
                if ($text !== '' && $text !== '-') {
                    $lines[] = "{$field->name}: " . mb_substr($text, 0, 1000);
                }
            }
            if (count($lines) > 0) {
                $out[$tid] = implode("\n", $lines);
            }
        }

        return $out;
    }

    /**
     * 构建单条任务的自定义字段可搜索文本
     */
    public static function buildSearchableText(ProjectTask $task): string
    {
        $map = self::buildSearchableTextMap([$task]);
        return $map[(int)$task->id] ?? '';
    }

    private static function valuesEqual($a, $b): bool
    {
        return json_encode($a, JSON_UNESCAPED_UNICODE) === json_encode($b, JSON_UNESCAPED_UNICODE);
    }
}
