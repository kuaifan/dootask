<?php

namespace Tests\Unit;

use App\Models\AbstractModel;
use App\Models\Project;
use App\Models\ProjectColumn;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\ProjectTaskVisibilityUser;
use App\Models\ProjectUser;
use App\Models\User;
use App\Module\Manticore\ManticoreTask;
use App\Services\RequestContext;
use App\Tasks\ManticoreSyncTask;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Facade;
use Tests\TestCase;

/**
 * 验证 Manticore 任务权限同步触发链路与事务边界：
 * 1. 修改任务负责人/成员在事务提交后投递 update_task_allowed_users，回滚不投递，连续修改不被 10s Cache 吞掉；
 * 2. 删除子任务成员时同步刷新子任务与父任务（task_pid）的 allowed_users；
 * 3. 项目成员角色变更（OWNER_DEPUTY 任命/罢免）触发 cascade_project_users 级联刷新私密任务权限；
 * 4. 父任务可见性变更与子任务升级为主任务（parent_id 变更）触发对应任务与原父任务权限同步。
 *
 * 注意：不使用 DatabaseTransactions，避免外层测试事务吞掉 DB::afterCommit 触发；
 * 测试数据在 tearDown() 中统一清理。
 */
class ManticoreTaskSyncTriggerTest extends TestCase
{
    /** @var array<int, mixed> */
    private array $deliveredTasks = [];

    /** @var int[] */
    private array $createdUserIds = [];

    /** @var int[] */
    private array $createdProjectIds = [];

    private int $maxTaskWorkerIdBefore = 0;

    protected function setUp(): void
    {
        parent::setUp();
        RequestContext::clean();
        $this->deliveredTasks = [];
        $this->createdUserIds = [];
        $this->createdProjectIds = [];
        $this->maxTaskWorkerIdBefore = (int)(DB::table('task_workers')->max('id') ?? 0);
        $this->bindFakeSwoole();
    }

    protected function tearDown(): void
    {
        try {
            while (DB::transactionLevel() > 0) {
                DB::rollBack();
            }

            app()->forgetInstance('swoole');
            DB::table('task_workers')->where('id', '>', $this->maxTaskWorkerIdBefore)->delete();

            if (!empty($this->createdProjectIds)) {
                $taskIds = DB::table('project_tasks')
                    ->whereIn('project_id', $this->createdProjectIds)
                    ->pluck('id')
                    ->all();
                if (!empty($taskIds)) {
                    DB::table('project_task_users')->whereIn('task_id', $taskIds)->delete();
                    DB::table('project_task_visibility_users')->whereIn('task_id', $taskIds)->delete();
                    DB::table('project_task_contents')->whereIn('task_id', $taskIds)->delete();
                    DB::table('project_task_handoffs')->whereIn('task_id', $taskIds)->delete();
                    DB::table('project_logs')->whereIn('task_id', $taskIds)->delete();
                    DB::table('project_tasks')->whereIn('id', $taskIds)->delete();
                }
                DB::table('project_logs')->whereIn('project_id', $this->createdProjectIds)->delete();
                DB::table('project_columns')->whereIn('project_id', $this->createdProjectIds)->delete();
                DB::table('project_users')->whereIn('project_id', $this->createdProjectIds)->delete();
                DB::table('projects')->whereIn('id', $this->createdProjectIds)->delete();
            }

            if (!empty($this->createdUserIds)) {
                DB::table('deleteds')->whereIn('userid', $this->createdUserIds)->delete();
                DB::table('users')->whereIn('userid', $this->createdUserIds)->delete();
            }

            RequestContext::clean();
        } finally {
            parent::tearDown();
        }
    }

    private function bindFakeSwoole(): void
    {
        $delivered = &$this->deliveredTasks;
        app()->instance('swoole', new class($delivered) {
            public int $worker_id = 0;
            public bool $taskworker = false;
            /** @var array<string, int> */
            public array $setting = ['worker_num' => 1];
            /** @var array<int, mixed> */
            private array $delivered;

            /**
             * @param array<int, mixed> $delivered
             */
            public function __construct(array &$delivered)
            {
                $this->delivered = &$delivered;
            }

            public function task(mixed $task): int
            {
                $this->delivered[] = $task;
                return count($this->delivered);
            }

            public function sendMessage(mixed $task, int $workerId): bool
            {
                $this->delivered[] = $task;
                return true;
            }
        });
    }

    /**
     * @return array<int, array{action: ?string, id: ?int}>
     */
    private function manticoreEvents(): array
    {
        $events = [];
        foreach ($this->deliveredTasks as $task) {
            if ($task instanceof ManticoreSyncTask) {
                $events[] = [
                    'action' => $task->getAction(),
                    'id' => $task->getDataId(),
                ];
            }
        }
        return $events;
    }

    private function makeUser(string $tag): User
    {
        $suffix = bin2hex(random_bytes(4));
        $now = Carbon::now();
        $id = DB::table('users')->insertGetId([
            'email' => "mcsync_{$tag}_{$suffix}@dootask.test",
            'nickname' => "McSync_{$tag}_{$suffix}",
            'bot' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $this->createdUserIds[] = $id;
        return User::find($id);
    }

    private function makeProject(string $name, User $owner): Project
    {
        $now = Carbon::now();
        $id = DB::table('projects')->insertGetId([
            'name' => $name,
            'userid' => $owner->userid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $this->createdProjectIds[] = $id;
        DB::table('project_users')->insert([
            'project_id' => $id,
            'userid' => $owner->userid,
            'owner' => ProjectUser::OWNER_PRIMARY,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('project_columns')->insert([
            'project_id' => $id,
            'name' => 'Default',
            'sort' => 1,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        return Project::find($id);
    }

    private function addProjectMemberRaw(int $projectId, User $user, int $owner = ProjectUser::OWNER_MEMBER): ProjectUser
    {
        $now = Carbon::now();
        $id = DB::table('project_users')->insertGetId([
            'project_id' => $projectId,
            'userid' => $user->userid,
            'owner' => $owner,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        return ProjectUser::find($id);
    }

    private function makeTaskRaw(Project $project, User $creator, array $attrs = []): ProjectTask
    {
        $now = Carbon::now();
        $columnId = (int)ProjectColumn::whereProjectId($project->id)->value('id');
        $id = DB::table('project_tasks')->insertGetId(array_merge([
            'parent_id' => 0,
            'project_id' => $project->id,
            'column_id' => $columnId,
            'dialog_id' => 0,
            'name' => 'Sync Test Task',
            'userid' => $creator->userid,
            'visibility' => 2,
            'created_at' => $now,
            'updated_at' => $now,
        ], $attrs));
        return ProjectTask::find($id);
    }

    private function actingAsUser(User $user): void
    {
        $request = Request::create('/api/project/task/update', 'POST');
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();
        RequestContext::save('auth', $user);
    }

    public function test_owner_change_triggers_after_commit_and_not_dropped_by_10s_dedup(): void
    {
        $projectOwner = $this->makeUser('owner');
        $memberA = $this->makeUser('memberA');
        $memberB = $this->makeUser('memberB');

        $project = $this->makeProject('Manticore Owner Sync Project', $projectOwner);
        $this->addProjectMemberRaw($project->id, $memberA);
        $this->addProjectMemberRaw($project->id, $memberB);

        $task = $this->makeTaskRaw($project, $projectOwner, ['name' => 'Private Sync Task', 'visibility' => 2]);
        $this->actingAsUser($projectOwner);

        // 事务回滚时绝不投递 ManticoreSyncTask
        try {
            AbstractModel::transaction(function () use ($task, $memberA) {
                ProjectTaskUser::createInstance([
                    'project_id' => $task->project_id,
                    'task_id' => $task->id,
                    'task_pid' => $task->id,
                    'userid' => $memberA->userid,
                    'owner' => 1,
                ])->save();
                // 事务未提交前不得提前投递
                $this->assertSame([], $this->manticoreEvents());
                throw new \RuntimeException('force rollback');
            });
        } catch (\Throwable) {
        }
        $this->assertSame([], $this->manticoreEvents(), '事务回滚不应投递 ManticoreSyncTask');

        // 第一次事务：将负责人设为 memberA（提交前不投递，提交后投递 1 次）
        AbstractModel::transaction(function () use ($task, $memberA) {
            ProjectTaskUser::createInstance([
                'project_id' => $task->project_id,
                'task_id' => $task->id,
                'task_pid' => $task->id,
                'userid' => $memberA->userid,
                'owner' => 1,
            ])->save();
            $this->assertSame([], $this->manticoreEvents(), '事务提交前不应提前投递');
        });

        $firstEvents = array_values(array_filter(
            $this->manticoreEvents(),
            static fn($e) => $e['action'] === 'update_task_allowed_users' && $e['id'] === $task->id
        ));
        $this->assertCount(1, $firstEvents, '首次修改负责人提交后应投递 1 次 update_task_allowed_users');
        $allowedAfterFirst = ManticoreTask::getAllowedUsers($task->refresh());
        $this->assertContains($projectOwner->userid, $allowedAfterFirst);
        $this->assertContains($memberA->userid, $allowedAfterFirst);
        $this->assertNotContains($memberB->userid, $allowedAfterFirst);

        // 紧接着第二次事务（10 秒窗口内，模拟 updateTask 先增新负责人再删旧负责人）：
        // 同事务内多次 ProjectTaskUser 变更合并为 1 次提交后投递，且不被 10s Cache 吞掉
        $this->deliveredTasks = [];
        AbstractModel::transaction(function () use ($task, $memberA, $memberB) {
            ProjectTaskUser::createInstance([
                'project_id' => $task->project_id,
                'task_id' => $task->id,
                'task_pid' => $task->id,
                'userid' => $memberB->userid,
                'owner' => 1,
            ])->save();
            ProjectTaskUser::whereTaskId($task->id)
                ->whereUserid($memberA->userid)
                ->remove();
            $this->assertSame([], $this->manticoreEvents(), '第二次事务提交前不应提前投递');
        });

        $secondEvents = array_values(array_filter(
            $this->manticoreEvents(),
            static fn($e) => $e['action'] === 'update_task_allowed_users' && $e['id'] === $task->id
        ));
        $this->assertCount(1, $secondEvents, '连续修改负责人（先增后删）提交后必须合并投递 1 次且不被 10s Cache 吞掉');

        $allowedAfterSecond = ManticoreTask::getAllowedUsers($task->refresh());
        $this->assertContains($projectOwner->userid, $allowedAfterSecond);
        $this->assertContains($memberB->userid, $allowedAfterSecond);
        $this->assertNotContains($memberA->userid, $allowedAfterSecond);

        // 指定成员可见（visibility=3）更新指定人员：事务提交后同样立即触发同步
        $this->deliveredTasks = [];
        AbstractModel::transaction(function () use ($task, $memberA) {
            $task->visibility = 3;
            $task->save();
            ProjectTaskVisibilityUser::createInstance([
                'project_id' => $task->project_id,
                'task_id' => $task->id,
                'userid' => $memberA->userid,
            ])->save();
            $this->assertSame([], $this->manticoreEvents());
        });
        $thirdEvents = $this->manticoreEvents();
        $this->assertContains(['action' => 'task_sync', 'id' => $task->id], $thirdEvents);
        $this->assertContains(['action' => 'update_task_allowed_users', 'id' => $task->id], $thirdEvents);
        $this->assertContains($memberA->userid, ManticoreTask::getAllowedUsers($task->refresh()));
    }

    public function test_subtask_member_deleted_and_project_deputy_role_change_and_task_upgrade_trigger_sync(): void
    {
        $projectOwner = $this->makeUser('powner2');
        $member = $this->makeUser('member2');
        $subMember = $this->makeUser('submember2');

        $project = $this->makeProject('Manticore Cascade Sync Project', $projectOwner);
        $memberRow = $this->addProjectMemberRaw($project->id, $member, ProjectUser::OWNER_MEMBER);
        $this->addProjectMemberRaw($project->id, $subMember, ProjectUser::OWNER_MEMBER);

        $parent = $this->makeTaskRaw($project, $projectOwner, ['name' => 'Parent V2', 'visibility' => 2]);
        $sub = $this->makeTaskRaw($project, $projectOwner, [
            'parent_id' => $parent->id,
            'name' => 'Sub V2',
            'visibility' => 2,
        ]);
        $subUser = ProjectTaskUser::createInstance([
            'project_id' => $project->id,
            'task_id' => $sub->id,
            'task_pid' => $parent->id,
            'userid' => $subMember->userid,
            'owner' => 1,
        ]);
        $subUser->save();

        // 1. 删除子任务成员：同时刷新子任务和父任务权限
        $this->deliveredTasks = [];
        $subUser->delete();
        $eventsAfterSubDelete = $this->manticoreEvents();
        $this->assertContains(['action' => 'update_task_allowed_users', 'id' => $sub->id], $eventsAfterSubDelete);
        $this->assertContains(['action' => 'update_task_allowed_users', 'id' => $parent->id], $eventsAfterSubDelete);
        $this->assertNotContains($subMember->userid, ManticoreTask::getAllowedUsers($parent->refresh()));

        // 2. 任命/罢免项目管理员（ProjectUser.owner 变更）：必须触发 cascade_project_users
        $this->deliveredTasks = [];
        $this->assertNotContains($member->userid, ManticoreTask::getAllowedUsers($parent));

        $memberRow->owner = ProjectUser::OWNER_DEPUTY;
        $memberRow->save();
        $this->assertContains(
            ['action' => 'cascade_project_users', 'id' => $project->id],
            $this->manticoreEvents(),
            '任命项目管理员应触发 cascade_project_users'
        );
        $this->assertContains($member->userid, ManticoreTask::getAllowedUsers($parent));

        $this->deliveredTasks = [];
        $memberRow->owner = ProjectUser::OWNER_MEMBER;
        $memberRow->save();
        $this->assertContains(
            ['action' => 'cascade_project_users', 'id' => $project->id],
            $this->manticoreEvents(),
            '罢免项目管理员应触发 cascade_project_users'
        );
        $this->assertNotContains($member->userid, ManticoreTask::getAllowedUsers($parent));

        // 3. 子任务升级为主任务（parent_id -> 0）：同步刷新子任务与原父任务权限
        $this->deliveredTasks = [];
        $sub->parent_id = 0;
        $sub->save();
        $eventsAfterUpgrade = $this->manticoreEvents();
        $this->assertContains(['action' => 'task_sync', 'id' => $sub->id], $eventsAfterUpgrade);
        $this->assertContains(['action' => 'update_task_allowed_users', 'id' => $parent->id], $eventsAfterUpgrade);
    }
}
