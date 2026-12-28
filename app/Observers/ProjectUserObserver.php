<?php

namespace App\Observers;

use App\Models\Deleted;
use App\Models\ProjectUser;
use App\Tasks\ManticoreSyncTask;

class ProjectUserObserver extends AbstractObserver
{
    /**
     * Handle the ProjectUser "created" event.
     *
     * @param  \App\Models\ProjectUser  $projectUser
     * @return void
     */
    public function created(ProjectUser $projectUser)
    {
        Deleted::forget('project', $projectUser->project_id, $projectUser->userid);
        
        // 更新项目权限
        self::taskDeliver(new ManticoreSyncTask('update_project_allowed_users', [
            'project_id' => $projectUser->project_id,
        ]));
        // 异步级联更新该项目下所有 visibility=1 的任务
        self::taskDeliver(new ManticoreSyncTask('cascade_project_users', [
            'project_id' => $projectUser->project_id,
        ]));
    }

    /**
     * Handle the ProjectUser "updated" event.
     *
     * @param  \App\Models\ProjectUser  $projectUser
     * @return void
     */
    public function updated(ProjectUser $projectUser)
    {
        // userid / owner / project_id 变更时需要同步项目及项目下任务权限
        // （移交项目、任命/罢免项目管理员均会影响私密任务的 allowed_users）
        if ($projectUser->isDirty(['userid', 'owner', 'project_id'])) {
            $projectIds = array_values(array_unique(array_filter(array_map('intval', [
                $projectUser->project_id,
                $projectUser->getOriginal('project_id'),
            ]), static fn($id) => $id > 0)));
            $needProjectSync = $projectUser->isDirty(['userid', 'project_id']);
            foreach ($projectIds as $projectId) {
                if ($needProjectSync) {
                    self::taskDeliver(new ManticoreSyncTask('update_project_allowed_users', [
                        'project_id' => $projectId,
                    ]));
                }
                self::taskDeliver(new ManticoreSyncTask('cascade_project_users', [
                    'project_id' => $projectId,
                ]));
            }
        }
    }

    /**
     * Handle the ProjectUser "deleted" event.
     *
     * @param  \App\Models\ProjectUser  $projectUser
     * @return void
     */
    public function deleted(ProjectUser $projectUser)
    {
        Deleted::record('project', $projectUser->project_id, $projectUser->userid);
        
        // 更新项目权限
        self::taskDeliver(new ManticoreSyncTask('update_project_allowed_users', [
            'project_id' => $projectUser->project_id,
        ]));
        // 异步级联更新该项目下所有 visibility=1 的任务
        self::taskDeliver(new ManticoreSyncTask('cascade_project_users', [
            'project_id' => $projectUser->project_id,
        ]));
    }

    /**
     * Handle the ProjectUser "restored" event.
     *
     * @param  \App\Models\ProjectUser  $projectUser
     * @return void
     */
    public function restored(ProjectUser $projectUser)
    {
        //
    }

    /**
     * Handle the ProjectUser "force deleted" event.
     *
     * @param  \App\Models\ProjectUser  $projectUser
     * @return void
     */
    public function forceDeleted(ProjectUser $projectUser)
    {
        //
    }
}
