<?php

namespace App\Module\Manticore;

use App\Models\ProjectTask;
use App\Models\ProjectTaskContent;
use App\Models\ProjectTaskUser;
use App\Models\ProjectTaskVisibilityUser;
use App\Models\ProjectUser;
use App\Module\Apps;
use App\Module\Base;
use App\Module\ProjectField\ProjectFieldService;
use Illuminate\Support\Facades\Log;

/**
 * Manticore Search 任务搜索类
 *
 * 权限逻辑说明：
 * - visibility = 1: 项目人员可见，通过项目成员计算 allowed_users
 * - visibility = 2: 任务人员可见，通过任务成员计算 allowed_users
 * - visibility = 3: 指定成员可见，通过任务成员 + 可见性成员计算 allowed_users
 * - 子任务继承父任务的 allowed_users
 *
 * 使用方法:
 *
 * 1. 搜索方法
 *    - 搜索任务: search($userid, $keyword, $searchType, $limit);
 *
 * 2. 同步方法
 *    - 单个同步: sync(ProjectTask $task);
 *    - 批量同步: batchSync($tasks);
 *    - 删除索引: delete($taskId);
 *
 * 3. 权限更新方法
 *    - 更新权限: updateAllowedUsers($taskId);
 *    - 项目成员变更级联更新: cascadeUpdateByProject($projectId);
 *    - 父任务变更级联到子任务: cascadeToChildren($taskId);
 *
 * 4. 工具方法
 *    - 清空索引: clear();
 */
class ManticoreTask
{
    /**
     * 最大内容长度（字符）。向量化输入在 ai 插件侧另有 30000 字符上限
     * （main.py _EMBEDDING_INPUT_MAX_CHARS），超出部分只参与全文检索
     */
    public const MAX_CONTENT_LENGTH = 50000; // 50K 字符

    /**
     * 搜索任务（支持全文、向量、混合搜索）
     *
     * @param int $userid 用户ID（权限过滤）
     * @param string $keyword 搜索关键词
     * @param string $searchType 搜索类型: text/vector/hybrid
     * @param int $limit 返回数量
     * @return array 搜索结果
     */
    public static function search(int $userid, string $keyword, string $searchType = 'hybrid', int $limit = 20): array
    {
        if (empty($keyword)) {
            return [];
        }

        if (!Apps::isInstalled("search")) {
            return [];
        }

        try {
            switch ($searchType) {
                case 'text':
                    return self::formatSearchResults(
                        ManticoreBase::taskFullTextSearch($keyword, $userid, $limit, 0)
                    );

                case 'vector':
                    $embedding = ManticoreBase::getEmbedding($keyword);
                    if (empty($embedding)) {
                        return self::formatSearchResults(
                            ManticoreBase::taskFullTextSearch($keyword, $userid, $limit, 0)
                        );
                    }
                    return self::formatSearchResults(
                        ManticoreBase::taskVectorSearch($embedding, $userid, $limit)
                    );

                case 'hybrid':
                default:
                    $embedding = ManticoreBase::getEmbedding($keyword);
                    return self::formatSearchResults(
                        ManticoreBase::taskHybridSearch($keyword, $embedding, $userid, $limit)
                    );
            }
        } catch (\Exception $e) {
            Log::error('Manticore task search error: ' . $e->getMessage());
            return [];
        }
    }


    /**
     * 格式化搜索结果
     *
     * @param array $results Manticore 返回的结果
     * @return array 格式化后的结果
     */
    private static function formatSearchResults(array $results): array
    {
        $formatted = [];
        foreach ($results as $item) {
            $formatted[] = [
                'task_id' => $item['task_id'],
                'id' => $item['task_id'],
                'project_id' => $item['project_id'],
                'userid' => $item['userid'],
                'visibility' => $item['visibility'],
                'name' => $item['task_name'],
                'desc_preview' => isset($item['task_desc']) ? mb_substr($item['task_desc'], 0, 300) : null,
                'content_preview' => isset($item['task_content']) ? mb_substr($item['task_content'], 0, 500) : null,
                'relevance' => $item['relevance'] ?? $item['similarity'] ?? $item['rrf_score'] ?? 0,
            ];
        }
        return $formatted;
    }

    // ==============================
    // 权限计算方法
    // ==============================

    /**
     * 获取任务的 allowed_users 列表
     *
     * 按与 ProjectTask::canBeViewedBy / scopeVisibleTo 一致的口径计算有权限查看此任务的用户列表：
     * - 有效可见性遵循 effectiveVisibility()（子任务继承父任务私密可见性）
     * - effectiveVisibility=1: 全部项目成员 + 任务成员
     * - effectiveVisibility=2: 项目负责人/管理员 + 任务成员 + 任务/父任务创建人（须仍为项目成员）
     * - effectiveVisibility=3: 在 visibility=2 基础上加上本任务及父任务的指定可见成员（须仍为项目成员）
     * - 任务成员：主任务含其子任务成员；子任务含其父任务成员（不跨兄弟子任务泄漏）
     *
     * @param ProjectTask $task 任务模型
     * @param int $depth 递归深度（保留签名兼容）
     * @param array $visited 已访问的任务ID（保留签名兼容）
     * @return array<int> 有权限的用户ID数组
     */
    public static function getAllowedUsers(ProjectTask $task, int $depth = 0, array $visited = []): array
    {
        if ($depth > 10 || in_array($task->id, $visited)) {
            return [];
        }

        return self::computeAllowedUsers($task);
    }

    /**
     * 计算任务 allowed_users（支持复用预加载的项目成员与负责人列表）
     *
     * @param ProjectTask $task
     * @param array<int>|null $projectMembers
     * @param array<int>|null $projectOwners
     * @return array<int>
     */
    private static function computeAllowedUsers(
        ProjectTask $task,
        ?array $projectMembers = null,
        ?array $projectOwners = null
    ): array {
        $taskId = intval($task->id);
        $projectId = intval($task->project_id);
        $parentId = intval($task->parent_id);

        if ($projectMembers === null || $projectOwners === null) {
            if ($projectId > 0) {
                $projectUsers = ProjectUser::where('project_id', $projectId)->get(['userid', 'owner']);
                $projectMembers = $projectUsers->pluck('userid')
                    ->map(static fn($v) => intval($v))
                    ->filter(static fn($v) => $v > 0)
                    ->unique()
                    ->values()
                    ->all();
                $projectOwners = $projectUsers
                    ->filter(static fn($row) => in_array(intval($row->owner), [
                        ProjectUser::OWNER_PRIMARY,
                        ProjectUser::OWNER_DEPUTY,
                    ], true))
                    ->pluck('userid')
                    ->map(static fn($v) => intval($v))
                    ->filter(static fn($v) => $v > 0)
                    ->unique()
                    ->values()
                    ->all();
            } else {
                $projectMembers = [];
                $projectOwners = [];
            }
        }

        $projectMemberSet = array_flip($projectMembers);

        // 任务成员（主任务含子任务成员；子任务含父任务成员，避免跨兄弟子任务泄漏）
        $taskMembers = [];
        if ($taskId > 0) {
            $taskMemberQuery = ProjectTaskUser::query();
            if ($parentId > 0) {
                $taskMemberQuery->whereIn('task_id', [$taskId, $parentId]);
            } else {
                $taskMemberQuery->where(function ($query) use ($taskId) {
                    $query->where('task_id', $taskId)
                        ->orWhere('task_pid', $taskId);
                });
            }
            $taskMembers = $taskMemberQuery->pluck('userid')
                ->map(static fn($v) => intval($v))
                ->filter(static fn($v) => $v > 0)
                ->all();
        }

        // 有效可见性（子任务继承父任务私密可见性）
        $parentTask = null;
        $effectiveVisibility = $task->effectiveVisibility($parentTask);

        if ($effectiveVisibility === 1) {
            $userids = array_merge($projectMembers, $taskMembers);
        } else {
            // visibility=2/3：项目负责人/管理员 + 任务成员
            $userids = array_merge($projectOwners, $taskMembers);

            // 任务创建人（须仍为项目成员）
            $creatorId = intval($task->userid);
            if ($creatorId > 0 && isset($projectMemberSet[$creatorId])) {
                $userids[] = $creatorId;
            }

            // 子任务的父任务创建人（须仍为项目成员）
            if ($parentTask) {
                $parentCreatorId = intval($parentTask->userid);
                if ($parentCreatorId > 0 && isset($projectMemberSet[$parentCreatorId])) {
                    $userids[] = $parentCreatorId;
                }
            }

            // visibility=3：本任务及父任务的指定可见成员（须仍为项目成员）
            if ($effectiveVisibility === 3 && $taskId > 0) {
                $visibilityTaskIds = [$taskId];
                if ($parentTask) {
                    $visibilityTaskIds[] = intval($parentTask->id);
                }
                $visUsers = ProjectTaskVisibilityUser::whereIn('task_id', $visibilityTaskIds)
                    ->pluck('userid')
                    ->map(static fn($v) => intval($v))
                    ->filter(static fn($v) => $v > 0 && isset($projectMemberSet[$v]))
                    ->all();
                $userids = array_merge($userids, $visUsers);
            }
        }

        return array_values(array_unique(array_filter(
            array_map('intval', $userids),
            static fn($id) => $id > 0
        )));
    }

    // ==============================
    // 同步方法
    // ==============================

    /**
     * 同步单个任务到 Manticore（含 allowed_users，向量由引擎 Auto Embeddings 自动生成）
     *
     * @param ProjectTask $task 任务模型
     * @return bool 是否成功
     */
    public static function sync(ProjectTask $task): bool
    {
        if (!Apps::isInstalled("search")) {
            return false;
        }

        // 已归档或已删除的任务不索引
        if ($task->archived_at || $task->deleted_at) {
            return self::delete($task->id);
        }

        try {
            return ManticoreBase::upsertTaskVector(self::buildRow($task));
        } catch (\Exception $e) {
            Log::error('Manticore task sync error: ' . $e->getMessage(), [
                'task_id' => $task->id,
                'task_name' => $task->name,
            ]);
            return false;
        }
    }

    /**
     * 构建任务索引行数据（含详细内容、自定义字段文本与 allowed_users）
     *
     * @param ProjectTask $task 任务模型
     * @param string|null $customFieldText 批量同步时预构建的自定义字段文本（null 时按单任务查询）
     * @return array 行数据
     */
    private static function buildRow(ProjectTask $task, ?string $customFieldText = null): array
    {
        $content = self::getTaskContent($task);
        $extra = $customFieldText ?? ProjectFieldService::buildSearchableText($task);
        if ($extra !== '') {
            $combined = $content !== '' ? ($content . "\n\n" . $extra) : $extra;
            $content = mb_substr($combined, 0, self::MAX_CONTENT_LENGTH);
        }
        return [
            'id' => $task->id,
            'task_id' => $task->id,
            'project_id' => $task->project_id ?? 0,
            'userid' => $task->userid ?? 0,
            'visibility' => $task->effectiveVisibility(),
            'task_name' => $task->name ?? '',
            'task_desc' => $task->desc ?? '',
            'task_content' => $content,
            'allowed_users' => self::getAllowedUsers($task),
        ];
    }

    /**
     * 获取任务详细内容
     *
     * @param ProjectTask $task 任务模型
     * @return string 任务内容
     */
    private static function getTaskContent(ProjectTask $task): string
    {
        try {
            $content = ProjectTaskContent::where('task_id', $task->id)->first();
            if (!$content) {
                return '';
            }

            // 解析内容
            $contentData = Base::json2array($content->content);
            $text = '';

            // 提取文本内容（内容可能是 blocks 格式）
            if (is_array($contentData)) {
                $text = self::extractTextFromContent($contentData);
            } elseif (is_string($contentData)) {
                $text = $contentData;
            }

            // 限制内容长度
            return mb_substr($text, 0, self::MAX_CONTENT_LENGTH);
        } catch (\Exception $e) {
            return '';
        }
    }

    /**
     * 从内容数组中提取文本
     *
     * @param array $contentData 内容数据
     * @return string 提取的文本
     */
    private static function extractTextFromContent(array $contentData): string
    {
        $texts = [];

        // 处理 blocks 格式
        if (isset($contentData['blocks']) && is_array($contentData['blocks'])) {
            foreach ($contentData['blocks'] as $block) {
                if (isset($block['text'])) {
                    $texts[] = $block['text'];
                }
                if (isset($block['data']['text'])) {
                    $texts[] = $block['data']['text'];
                }
            }
        }

        // 处理其他格式
        if (isset($contentData['text'])) {
            $texts[] = $contentData['text'];
        }

        return implode(' ', $texts);
    }

    /**
     * 批量同步任务（每块一条多行 REPLACE，向量由引擎自动生成）
     *
     * @param iterable $tasks 任务列表
     * @return int 成功同步的数量
     */
    public static function batchSync(iterable $tasks): int
    {
        if (!Apps::isInstalled("search")) {
            return 0;
        }

        $count = 0;
        $rows = [];
        $activeTasks = [];
        foreach ($tasks as $task) {
            if ($task->archived_at || $task->deleted_at) {
                if (self::delete($task->id)) {
                    $count++;
                }
                continue;
            }
            $activeTasks[] = $task;
        }
        $customTextMap = ProjectFieldService::buildSearchableTextMap($activeTasks);
        foreach ($activeTasks as $task) {
            try {
                $rows[] = self::buildRow($task, $customTextMap[(int)$task->id] ?? '');
            } catch (\Exception $e) {
                Log::error('Manticore task batchSync build error: ' . $e->getMessage(), [
                    'task_id' => $task->id,
                ]);
            }
        }

        return $count + ManticoreBase::batchUpsertVectors('task', $rows);
    }

    /**
     * 删除任务索引
     *
     * @param int $taskId 任务ID
     * @return bool 是否成功
     */
    public static function delete(int $taskId): bool
    {
        if (!Apps::isInstalled("search")) {
            return false;
        }

        return ManticoreBase::deleteTaskVector($taskId);
    }

    /**
     * 清空所有索引
     *
     * @return bool 是否成功
     */
    public static function clear(): bool
    {
        if (!Apps::isInstalled("search")) {
            return false;
        }

        return ManticoreBase::clearAllTaskVectors();
    }

    /**
     * 获取已索引任务数量
     *
     * @return int 数量
     */
    public static function getIndexedCount(): int
    {
        if (!Apps::isInstalled("search")) {
            return 0;
        }

        return ManticoreBase::getIndexedTaskCount();
    }

    // ==============================
    // 权限更新方法
    // ==============================

    /**
     * 更新任务的 allowed_users 权限列表
     * 重新计算并更新 Manticore 中的权限
     *
     * @param int $taskId 任务ID
     * @return bool 是否成功
     */
    public static function updateAllowedUsers(int $taskId): bool
    {
        if (!Apps::isInstalled("search") || $taskId <= 0) {
            return false;
        }

        try {
            $task = ProjectTask::find($taskId);
            if (!$task) {
                return false;
            }
            if ($task->archived_at || $task->deleted_at) {
                return self::delete($taskId);
            }

            $userids = self::getAllowedUsers($task);
            return ManticoreBase::updateTaskAllowedUsers($taskId, $userids);
        } catch (\Exception $e) {
            Log::error('Manticore updateAllowedUsers error: ' . $e->getMessage(), ['task_id' => $taskId]);
            return false;
        }
    }

    /**
     * 级联更新项目下所有未删除、未归档任务的 allowed_users（含公开与私密任务、子任务）
     * 当项目成员增删或负责人/管理员角色变更时调用
     *
     * @param int $projectId 项目ID
     * @return int 更新的任务数量
     */
    public static function cascadeUpdateByProject(int $projectId): int
    {
        if (!Apps::isInstalled("search") || $projectId <= 0) {
            return 0;
        }

        try {
            // 预加载项目全部成员与负责人/管理员，避免 chunk 内 N+1 查询
            $projectUsers = ProjectUser::where('project_id', $projectId)->get(['userid', 'owner']);
            $projectMembers = $projectUsers->pluck('userid')
                ->map(static fn($v) => intval($v))
                ->filter(static fn($v) => $v > 0)
                ->unique()
                ->values()
                ->all();
            $projectOwners = $projectUsers
                ->filter(static fn($row) => in_array(intval($row->owner), [
                    ProjectUser::OWNER_PRIMARY,
                    ProjectUser::OWNER_DEPUTY,
                ], true))
                ->pluck('userid')
                ->map(static fn($v) => intval($v))
                ->filter(static fn($v) => $v > 0)
                ->unique()
                ->values()
                ->all();

            // 分批更新该项目下所有未删除、未归档的任务（含私密任务与子任务）
            $count = 0;
            ProjectTask::where('project_id', $projectId)
                ->whereNull('deleted_at')
                ->whereNull('archived_at')
                ->chunkById(100, function ($tasks) use ($projectMembers, $projectOwners, &$count) {
                    foreach ($tasks as $task) {
                        $allowedUsers = self::computeAllowedUsers($task, $projectMembers, $projectOwners);
                        ManticoreBase::updateTaskAllowedUsers($task->id, $allowedUsers);
                        $count++;
                    }
                });

            return $count;
        } catch (\Exception $e) {
            Log::error('Manticore cascadeUpdateByProject error: ' . $e->getMessage(), ['project_id' => $projectId]);
            return 0;
        }
    }

    /**
     * 级联更新所有子任务的 allowed_users
     * 当父任务的成员变更时调用
     *
     * @param int $taskId 父任务ID
     * @return void
     */
    public static function cascadeToChildren(int $taskId): void
    {
        if (!Apps::isInstalled("search") || $taskId <= 0) {
            return;
        }

        try {
            ProjectTask::where('parent_id', $taskId)
                ->whereNull('deleted_at')
                ->whereNull('archived_at')
                ->each(function ($child) {
                    $allowedUsers = self::getAllowedUsers($child);
                    ManticoreBase::updateTaskAllowedUsers($child->id, $allowedUsers);
                    // 递归处理子任务的子任务
                    self::cascadeToChildren($child->id);
                });
        } catch (\Exception $e) {
            Log::error('Manticore cascadeToChildren error: ' . $e->getMessage(), ['task_id' => $taskId]);
        }
    }
}
