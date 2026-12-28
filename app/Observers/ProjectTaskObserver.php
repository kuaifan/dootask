<?php

namespace App\Observers;

use App\Module\ProjectTaskHandoffRecord;
use App\Models\Deleted;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\ProjectTaskVisibilityUser;
use App\Models\ProjectUser;
use App\Tasks\ManticoreSyncTask;

class ProjectTaskObserver extends AbstractObserver
{
    /**
     * Handle the ProjectTask "created" event.
     *
     * @param  \App\Models\ProjectTask  $projectTask
     * @return void
     */
    public function created(ProjectTask $projectTask)
    {
        self::taskDeliver(new ManticoreSyncTask('task_sync', $projectTask->toArray()));
    }

    /**
     * Handle the ProjectTask "updated" event.
     *
     * @param  \App\Models\ProjectTask  $projectTask
     * @return void
     */
    public function updated(ProjectTask $projectTask)
    {
        ProjectTaskHandoffRecord::updated($projectTask);
        if ($projectTask->isDirty('visibility')) {
            self::visibilityUpdate($projectTask);
        }
        if ($projectTask->isDirty('archived_at')) {
            if ($projectTask->archived_at) {
                Deleted::record('projectTask', $projectTask->id, self::userids($projectTask));
            } else {
                Deleted::forget('projectTask', $projectTask->id, self::userids($projectTask));
            }
        }

        // 检查是否有搜索相关字段变化或权限相关字段变化
        // visibility / userid 变化会影响 allowed_users 计算
        // parent_id 变化会影响子任务继承及原/新父任务权限
        // project_id 变化会影响任务所属项目成员与负责人权限
        $searchableFields = ['name', 'desc', 'archived_at', 'project_id', 'visibility', 'parent_id', 'userid'];
        $isDirty = false;
        foreach ($searchableFields as $field) {
            if ($projectTask->isDirty($field)) {
                $isDirty = true;
                break;
            }
        }

        if ($isDirty) {
            if ($projectTask->archived_at) {
                self::taskDeliver(new ManticoreSyncTask('task_delete', ['task_id' => $projectTask->id]));
            } else {
                // 重新同步任务（会重新计算 allowed_users）
                self::taskDeliver(new ManticoreSyncTask('task_sync', $projectTask->toArray()));

                // 主任务可见性/项目/创建人变化时，额外触发权限级联刷新其全部子任务
                if (
                    intval($projectTask->parent_id) === 0
                    && $projectTask->isDirty(['visibility', 'project_id', 'userid'])
                ) {
                    self::taskDeliver(new ManticoreSyncTask('update_task_allowed_users', [
                        'task_id' => $projectTask->id,
                    ]));
                }
            }
        }

        // parent_id 变更（如子任务升级为主任务）时，刷新原父任务与新父任务的 allowed_users
        if ($projectTask->isDirty('parent_id')) {
            $oldParentId = intval($projectTask->getOriginal('parent_id'));
            $newParentId = intval($projectTask->parent_id);
            if ($oldParentId > 0 && $oldParentId !== $newParentId) {
                self::taskDeliver(new ManticoreSyncTask('update_task_allowed_users', [
                    'task_id' => $oldParentId,
                ]));
            }
            if ($newParentId > 0 && $newParentId !== $oldParentId) {
                self::taskDeliver(new ManticoreSyncTask('update_task_allowed_users', [
                    'task_id' => $newParentId,
                ]));
            }
        }
    }

    /**
     * Handle the ProjectTask "deleted" event.
     *
     * @param  \App\Models\ProjectTask  $projectTask
     * @return void
     */
    public function deleted(ProjectTask $projectTask)
    {
        Deleted::record('projectTask', $projectTask->id, self::userids($projectTask));
        self::taskDeliver(new ManticoreSyncTask('task_delete', ['task_id' => $projectTask->id]));
    }

    /**
     * Handle the ProjectTask "restored" event.
     *
     * @param  \App\Models\ProjectTask  $projectTask
     * @return void
     */
    public function restored(ProjectTask $projectTask)
    {
        Deleted::forget('projectTask', $projectTask->id, self::userids($projectTask));
        self::taskDeliver(new ManticoreSyncTask('task_sync', $projectTask->toArray()));
    }

    /**
     * Handle the ProjectTask "force deleted" event.
     *
     * @param  \App\Models\ProjectTask  $projectTask
     * @return void
     */
    public function forceDeleted(ProjectTask $projectTask)
    {
        self::taskDeliver(new ManticoreSyncTask('task_delete', ['task_id' => $projectTask->id]));
    }

    /**
     * @param ProjectTask $projectTask
     * @param string[]|string $dataType
     * @return array
     */
    public static function userids(ProjectTask $projectTask, array|string $dataType = 'project')
    {
        if (!is_array($dataType)) {
            $dataType = [$dataType];
        }
        if (in_array('project', $dataType)) {
            return ProjectUser::whereProjectId($projectTask->project_id)->pluck('userid')->toArray();
        }
        if (in_array('projectOwnerUser', $dataType)) {
            return ProjectUser::whereProjectId($projectTask->project_id)
                ->whereIn('owner', [ProjectUser::OWNER_PRIMARY, ProjectUser::OWNER_DEPUTY])
                ->pluck('userid')->toArray();
        }
        $array = [];
        if (in_array('task', $dataType)) {
            $array = array_merge($array, ProjectTaskUser::whereTaskId($projectTask->id)->orWhere('task_pid' ,$projectTask->id)->pluck('userid')->toArray());
        }
        if (in_array('visibility', $dataType)) {
            $array = array_merge($array, ProjectTaskVisibilityUser::whereTaskId($projectTask->id)->pluck('userid')->toArray());
        }
        return array_values(array_filter(array_unique($array)));
    }

    /**
     * 可见性更新
     * @param ProjectTask $projectTask
     */
    public static function visibilityUpdate(ProjectTask $projectTask)
    {
        $projectUserids = self::userids($projectTask);
        switch ($projectTask->visibility) {
            case 1:
                Deleted::forget('projectTask', $projectTask->id, $projectUserids);
                break;
            case 2:
            case 3:
                $dataType = $projectTask->visibility == 2 ? ['task'] : ['task', 'visibility'];
                $forgetUserids = self::userids($projectTask, $dataType);
                $projectOwnerUserIds = self::userids($projectTask, 'projectOwnerUser');
                $recordUserids = array_diff($projectUserids, $forgetUserids, $projectOwnerUserIds);
                Deleted::record('projectTask', $projectTask->id, $recordUserids);
                Deleted::forget('projectTask', $projectTask->id, $forgetUserids);
                break;
        }
        ProjectTask::whereParentId($projectTask->id)->change(['visibility' => $projectTask->visibility]);
    }
}
