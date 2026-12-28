<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Http\Controllers\Api\DialogController;
use App\Http\Controllers\Api\ProjectController;
use App\Http\Controllers\Api\SearchController;
use App\Models\AiConversation;
use App\Models\Project;
use App\Models\ProjectField;
use App\Models\ProjectLog;
use App\Models\ProjectTask;
use App\Models\ProjectTaskContent;
use App\Models\ProjectTaskFieldValue;
use App\Models\ProjectTaskFile;
use App\Models\ProjectTaskUser;
use App\Models\ProjectTaskVisibilityUser;
use App\Models\ProjectUser;
use App\Models\User;
use App\Models\UserDepartment;
use App\Models\UserDepartmentMember;
use App\Module\AiAgent\AgentService;
use App\Services\RequestContext;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Facade;
use ReflectionMethod;
use Tests\TestCase;

class TaskVisibilitySecurityTest extends TestCase
{
    use DatabaseTransactions;

    protected function tearDown(): void
    {
        RequestContext::clean();
        parent::tearDown();
    }

    private function makeUser(string $tag): User
    {
        $suffix = bin2hex(random_bytes(4));
        $user = User::createInstance([
            'email' => "vis_{$tag}_{$suffix}@dootask.test",
            'nickname' => "User_{$tag}_{$suffix}",
            'bot' => 0,
        ]);
        $user->save();
        return $user->refresh();
    }

    private function makeProject(string $name, User $primaryOwner): Project
    {
        $now = Carbon::now();
        $id = Project::insertGetId([
            'name' => $name,
            'userid' => $primaryOwner->userid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $this->addProjectMember($id, $primaryOwner, ProjectUser::OWNER_PRIMARY);
        return Project::find($id);
    }

    private function addProjectMember(int $projectId, User $user, int $owner = ProjectUser::OWNER_MEMBER): void
    {
        $now = Carbon::now();
        ProjectUser::insert([
            'project_id' => $projectId,
            'userid' => $user->userid,
            'owner' => $owner,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    private function makeTask(Project $project, User $creator, array $attrs = []): ProjectTask
    {
        $now = Carbon::now();
        $id = ProjectTask::insertGetId(array_merge([
            'parent_id' => 0,
            'project_id' => $project->id,
            'column_id' => 0,
            'dialog_id' => 0,
            'name' => 'Test Task',
            'userid' => $creator->userid,
            'visibility' => 1,
            'created_at' => $now,
            'updated_at' => $now,
        ], $attrs));
        return ProjectTask::find($id);
    }

    private function addTaskMember(ProjectTask $task, User $user, int $owner = 1): void
    {
        $now = Carbon::now();
        ProjectTaskUser::insert([
            'project_id' => $task->project_id,
            'task_id' => $task->id,
            'task_pid' => $task->parent_id ?: $task->id,
            'userid' => $user->userid,
            'owner' => $owner,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    private function addVisibilityUser(ProjectTask $task, User $user): void
    {
        $now = Carbon::now();
        ProjectTaskVisibilityUser::insert([
            'project_id' => $task->project_id,
            'task_id' => $task->id,
            'userid' => $user->userid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    private function actingAsUser(User $user, array $params = [], string $uri = '/api/project/task/one', string $method = 'GET'): void
    {
        $request = Request::create($uri, $method, $params);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();
        RequestContext::save('auth', $user);
    }

    private function assertApiDenied(callable $fn, string $label): void
    {
        try {
            $fn();
            $this->fail("Expected ApiException for: {$label}");
        } catch (ApiException $e) {
            $this->assertSame(-4002, $e->getCode(), "Unexpected error code for {$label}: {$e->getMessage()}");
        }
    }

    public function test_private_task_visibility_2_and_3_blocks_ordinary_member_and_allows_authorized_roles(): void
    {
        $projectOwner = $this->makeUser('powner');
        $projectDeputy = $this->makeUser('pdeputy');
        $taskOwner = $this->makeUser('towner');
        $taskAssister = $this->makeUser('tassist');
        $designated = $this->makeUser('designated');
        $ordinary = $this->makeUser('ordinary');
        $outsider = $this->makeUser('outsider');

        $project = $this->makeProject('Secret Project', $projectOwner);
        $this->addProjectMember($project->id, $projectDeputy, ProjectUser::OWNER_DEPUTY);
        $this->addProjectMember($project->id, $taskOwner);
        $this->addProjectMember($project->id, $taskAssister);
        $this->addProjectMember($project->id, $designated);
        $this->addProjectMember($project->id, $ordinary);

        // visibility = 2（任务人员可见），即使存在陈旧的 visibility_users 记录也不得放行
        $taskV2 = $this->makeTask($project, $taskOwner, ['name' => 'Private V2', 'visibility' => 2]);
        $this->addTaskMember($taskV2, $taskOwner, 1);
        $this->addTaskMember($taskV2, $taskAssister, 0);
        $this->addVisibilityUser($taskV2, $designated);

        // visibility = 3（指定成员可见）
        $taskV3 = $this->makeTask($project, $taskOwner, ['name' => 'Private V3', 'visibility' => 3]);
        $this->addTaskMember($taskV3, $taskOwner, 1);
        $this->addTaskMember($taskV3, $taskAssister, 0);
        $this->addVisibilityUser($taskV3, $designated);
        // 脏数据：非项目成员出现在指定可见表中也不得跨项目越权
        $this->addVisibilityUser($taskV3, $outsider);

        // visibility = 1（项目人员可见）
        $taskV1 = $this->makeTask($project, $taskOwner, ['name' => 'Public V1', 'visibility' => 1]);
        $this->addTaskMember($taskV1, $taskOwner, 1);

        // 1. canBeViewedBy 矩阵校验
        $this->assertTrue($taskV2->canBeViewedBy($projectOwner));
        $this->assertTrue($taskV2->canBeViewedBy($projectDeputy));
        $this->assertTrue($taskV2->canBeViewedBy($taskOwner));
        $this->assertTrue($taskV2->canBeViewedBy($taskAssister));
        $this->assertFalse($taskV2->canBeViewedBy($designated));
        $this->assertFalse($taskV2->canBeViewedBy($ordinary));
        $this->assertFalse($taskV2->canBeViewedBy($outsider));

        $this->assertTrue($taskV3->canBeViewedBy($projectOwner));
        $this->assertTrue($taskV3->canBeViewedBy($projectDeputy));
        $this->assertTrue($taskV3->canBeViewedBy($taskOwner));
        $this->assertTrue($taskV3->canBeViewedBy($taskAssister));
        $this->assertTrue($taskV3->canBeViewedBy($designated));
        $this->assertFalse($taskV3->canBeViewedBy($ordinary));
        $this->assertFalse($taskV3->canBeViewedBy($outsider));

        $this->assertTrue($taskV1->canBeViewedBy($ordinary));
        $this->assertFalse($taskV1->canBeViewedBy($outsider));

        // 2. userTask / findForDepartmentView 及所有下游读取入口统一拦截至普通项目成员
        $now = Carbon::now();
        ProjectTaskContent::insert([
            'project_id' => $project->id,
            'task_id' => $taskV2->id,
            'userid' => $taskOwner->userid,
            'desc' => 'secret desc',
            'content' => json_encode(['url' => '']),
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        ProjectLog::insert([
            'project_id' => $project->id,
            'column_id' => 0,
            'task_id' => $taskV2->id,
            'userid' => $taskOwner->userid,
            'detail' => 'secret log',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $controller = new ProjectController();
        foreach ([$taskV2, $taskV3] as $privateTask) {
            $this->actingAsUser($ordinary, ['task_id' => $privateTask->id]);
            $this->assertApiDenied(fn() => ProjectTask::userTask($privateTask->id), "userTask v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => ProjectTask::findForDepartmentView($privateTask->id, null), "findForDepartmentView v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__one(), "task__one v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__content(), "task__content v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__content_history(), "task__content_history v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__files(), "task__files v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__subdata(), "task__subdata v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->task__related(), "task__related v{$privateTask->visibility}");
            $this->assertApiDenied(fn() => $controller->log__lists(), "log__lists v{$privateTask->visibility}");

            // checkVisibility=false 仅用于显式跳过可见性的内部场景
            $bypassed = ProjectTask::userTask($privateTask->id, true, true, [], false);
            $this->assertSame($privateTask->id, $bypassed->id);
        }

        // 跨项目用户被拒（含 visibility=1/2/3）
        foreach ([$taskV1, $taskV2, $taskV3] as $anyTask) {
            $this->actingAsUser($outsider, ['task_id' => $anyTask->id]);
            $this->assertApiDenied(fn() => ProjectTask::userTask($anyTask->id), "outsider userTask v{$anyTask->visibility}");
        }

        // 合法角色均正常放行
        foreach ([$projectOwner, $projectDeputy, $taskOwner, $taskAssister] as $allowed) {
            $this->actingAsUser($allowed, ['task_id' => $taskV2->id]);
            $one = $controller->task__one();
            $this->assertSame(1, $one['ret']);
            $this->assertSame($taskV2->id, $one['data']['id']);

            $hist = $controller->task__content_history();
            $this->assertSame(1, $hist['ret']);

            $logs = $controller->log__lists();
            $this->assertSame(1, $logs['ret']);
        }

        // 指定可见人在 visibility=3 放行、visibility=2 被拒
        $this->actingAsUser($designated, ['task_id' => $taskV3->id]);
        $this->assertSame(1, $controller->task__one()['ret']);
        $this->actingAsUser($designated, ['task_id' => $taskV2->id]);
        $this->assertApiDenied(fn() => $controller->task__one(), 'designated on v2');
    }

    public function test_subtask_inherits_parent_visibility_and_blocks_department_readonly_leak(): void
    {
        $projectOwner = $this->makeUser('sub_powner');
        $parentOwner = $this->makeUser('sub_parent_owner');
        $subOwner = $this->makeUser('sub_owner');
        $designated = $this->makeUser('sub_designated');
        $ordinary = $this->makeUser('sub_ordinary');
        $deptOwner = $this->makeUser('sub_dept_owner');

        $project = $this->makeProject('Subtask Visibility Project', $projectOwner);
        $this->addProjectMember($project->id, $parentOwner);
        $this->addProjectMember($project->id, $subOwner);
        $this->addProjectMember($project->id, $designated);
        $this->addProjectMember($project->id, $ordinary);

        // 构造部门负责人只读视角：deptOwner 管理 parentOwner，但不属于该项目
        $dept = UserDepartment::createInstance([
            'name' => 'SecDept_' . bin2hex(random_bytes(3)),
            'owner_userid' => $deptOwner->userid,
        ]);
        $dept->save();
        UserDepartmentMember::addMember((int)$dept->id, (int)$parentOwner->userid);

        // 父任务 visibility=2，子任务故意保留 visibility=1 模拟历史/未同步数据
        $parentV2 = $this->makeTask($project, $parentOwner, ['name' => 'Parent V2', 'visibility' => 2]);
        $this->addTaskMember($parentV2, $parentOwner, 1);
        $subOfV2 = $this->makeTask($project, $parentOwner, [
            'parent_id' => $parentV2->id,
            'name' => 'Sub Of V2',
            'visibility' => 1,
        ]);
        $this->addTaskMember($subOfV2, $subOwner, 1);

        // 父任务 visibility=3（指定成员仅挂在父任务上），子任务 visibility=3 且无自身 visibility_users 记录
        $parentV3 = $this->makeTask($project, $parentOwner, ['name' => 'Parent V3', 'visibility' => 3]);
        $this->addTaskMember($parentV3, $parentOwner, 1);
        $this->addVisibilityUser($parentV3, $designated);
        $subOfV3 = $this->makeTask($project, $parentOwner, [
            'parent_id' => $parentV3->id,
            'name' => 'Sub Of V3',
            'visibility' => 3,
        ]);
        $this->addTaskMember($subOfV3, $subOwner, 1);

        // 子任务成员可看主任务，父任务成员也可看子任务；普通同项目成员被拒
        $this->assertTrue($parentV2->canBeViewedBy($subOwner));
        $this->assertTrue($subOfV2->canBeViewedBy($parentOwner));
        $this->assertTrue($subOfV2->canBeViewedBy($subOwner));
        $this->assertTrue($subOfV2->canBeViewedBy($projectOwner));
        $this->assertFalse($subOfV2->canBeViewedBy($ordinary));
        $this->assertFalse($subOfV2->canBeViewedBy($deptOwner));

        // visibility=3 子任务继承父任务指定可见成员
        $this->assertTrue($subOfV3->canBeViewedBy($designated));
        $this->assertTrue($subOfV3->canBeViewedBy($parentOwner));
        $this->assertTrue($subOfV3->canBeViewedBy($subOwner));
        $this->assertFalse($subOfV3->canBeViewedBy($ordinary));

        // userTask 与 findForDepartmentView 同步拦截至普通项目成员和部门只读视角
        $this->actingAsUser($ordinary);
        $this->assertApiDenied(fn() => ProjectTask::userTask($subOfV2->id), 'ordinary on subOfV2');
        $this->assertApiDenied(fn() => ProjectTask::userTask($subOfV3->id), 'ordinary on subOfV3');

        $this->actingAsUser($deptOwner);
        $this->assertApiDenied(fn() => ProjectTask::findForDepartmentView($subOfV2->id, null), 'deptOwner on subOfV2');

        // 父任务指定可见成员通过 userTask / task__one 正常读取子任务
        $controller = new ProjectController();
        $this->actingAsUser($designated, ['task_id' => $subOfV3->id]);
        $res = $controller->task__one();
        $this->assertSame(1, $res['ret']);
        $this->assertSame($subOfV3->id, $res['data']['id']);
    }

    public function test_task_filedetail_blocks_only_update_at_probe_for_unauthorized_users(): void
    {
        $projectOwner = $this->makeUser('fd_powner');
        $taskOwner = $this->makeUser('fd_towner');
        $ordinary = $this->makeUser('fd_ordinary');
        $outsider = $this->makeUser('fd_outsider');

        $project = $this->makeProject('File Detail Project', $projectOwner);
        $this->addProjectMember($project->id, $taskOwner);
        $this->addProjectMember($project->id, $ordinary);

        $privateTask = $this->makeTask($project, $taskOwner, ['name' => 'Secret File Task', 'visibility' => 2]);
        $this->addTaskMember($privateTask, $taskOwner, 1);

        $now = Carbon::now();
        $fileId = ProjectTaskFile::insertGetId([
            'project_id' => $project->id,
            'task_id' => $privateTask->id,
            'name' => 'confidential.txt',
            'size' => 128,
            'ext' => 'txt',
            'path' => 'uploads/task/confidential.txt',
            'thumb' => '',
            'userid' => $taskOwner->userid,
            'download' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $controller = new ProjectController();

        // 同项目普通成员使用 only_update_at=yes 探测私密任务附件 -> 必须拦截
        $this->actingAsUser($ordinary, ['file_id' => $fileId, 'only_update_at' => 'yes']);
        $this->assertApiDenied(fn() => $controller->task__filedetail(), 'ordinary filedetail only_update_at=yes');

        $this->actingAsUser($ordinary, ['file_id' => $fileId, 'only_update_at' => 'no']);
        $this->assertApiDenied(fn() => $controller->task__filedetail(), 'ordinary filedetail only_update_at=no');

        // 跨项目用户探测 -> 必须拦截
        $this->actingAsUser($outsider, ['file_id' => $fileId, 'only_update_at' => 'yes']);
        $this->assertApiDenied(fn() => $controller->task__filedetail(), 'outsider filedetail only_update_at=yes');

        // 任务负责人与项目负责人放行
        foreach ([$taskOwner, $projectOwner] as $allowed) {
            $this->actingAsUser($allowed, ['file_id' => $fileId, 'only_update_at' => 'yes']);
            $res = $controller->task__filedetail();
            $this->assertSame(1, $res['ret']);
            $this->assertSame($fileId, $res['data']['id']);
            $this->assertNotEmpty($res['data']['update_at']);
        }
    }

    public function test_task_easylists_filters_cross_project_and_private_tasks_while_preserving_valid_conflicts(): void
    {
        $ownerA = $this->makeUser('easy_ownerA');
        $deputyA = $this->makeUser('easy_deputyA');
        $teammate = $this->makeUser('easy_teammate');
        $designated = $this->makeUser('easy_designated');
        $viewer = $this->makeUser('easy_viewer');
        $ownerB = $this->makeUser('easy_ownerB');

        // 项目 A：viewer、teammate、designated、ownerA、deputyA 同属项目 A
        $projectA = $this->makeProject('Shared Project A', $ownerA);
        $this->addProjectMember($projectA->id, $deputyA, ProjectUser::OWNER_DEPUTY);
        $this->addProjectMember($projectA->id, $teammate);
        $this->addProjectMember($projectA->id, $designated);
        $this->addProjectMember($projectA->id, $viewer);

        // 项目 B：仅 ownerB 和 teammate 属于项目 B（viewer 不在项目 B）
        $projectB = $this->makeProject('Other Project B', $ownerB);
        $this->addProjectMember($projectB->id, $teammate);

        $start = Carbon::now()->startOfDay();
        $end = Carbon::now()->addDays(2)->endOfDay();
        $timeAttrs = ['start_at' => $start, 'end_at' => $end];

        // 项目 A 公开任务（teammate 负责）
        $taskAPublic = $this->makeTask($projectA, $teammate, $timeAttrs + ['name' => 'A Public', 'visibility' => 1]);
        $this->addTaskMember($taskAPublic, $teammate, 1);

        // 项目 A 私密任务 visibility=2（teammate 负责）
        $taskAPrivate2 = $this->makeTask($projectA, $teammate, $timeAttrs + ['name' => 'A Private 2', 'visibility' => 2]);
        $this->addTaskMember($taskAPrivate2, $teammate, 1);

        // 项目 A 指定成员任务 visibility=3（teammate 负责，designated 可见）
        $taskAPrivate3 = $this->makeTask($projectA, $teammate, $timeAttrs + ['name' => 'A Private 3', 'visibility' => 3]);
        $this->addTaskMember($taskAPrivate3, $teammate, 1);
        $this->addVisibilityUser($taskAPrivate3, $designated);

        // 项目 A 私密父任务(v2)下的子任务（DB visibility=1，teammate 负责）
        $taskAParentV2 = $this->makeTask($projectA, $ownerA, $timeAttrs + ['name' => 'A Parent V2', 'visibility' => 2]);
        $this->addTaskMember($taskAParentV2, $ownerA, 1);
        $taskASubOfV2 = $this->makeTask($projectA, $ownerA, $timeAttrs + [
            'parent_id' => $taskAParentV2->id,
            'name' => 'A Sub Of V2',
            'visibility' => 1,
        ]);
        $this->addTaskMember($taskASubOfV2, $teammate, 1);

        // 项目 A 中 viewer 自己负责的私密任务
        $taskViewerOwnPrivate = $this->makeTask($projectA, $viewer, $timeAttrs + ['name' => 'Viewer Own Private', 'visibility' => 2]);
        $this->addTaskMember($taskViewerOwnPrivate, $viewer, 1);

        // 项目 B 公开任务（teammate 负责，对 viewer 属于跨项目）
        $taskBPublic = $this->makeTask($projectB, $teammate, $timeAttrs + ['name' => 'B Secret Cross Project', 'visibility' => 1]);
        $this->addTaskMember($taskBPublic, $teammate, 1);

        $controller = new ProjectController();
        $extractIds = static function (array $res): array {
            $items = $res['data']->toArray()['data'] ?? [];
            return array_values(array_map(static fn($row) => intval($row['id']), $items));
        };

        // 1. 普通同项目成员 viewer 查 teammate：仅可见 A Public；过滤 A Private 2/3、A Sub Of V2、B Public
        $this->actingAsUser($viewer, ['userid' => (string)$teammate->userid]);
        $viewerIds = $extractIds($controller->task__easylists());
        $this->assertContains($taskAPublic->id, $viewerIds);
        $this->assertNotContains($taskAPrivate2->id, $viewerIds);
        $this->assertNotContains($taskAPrivate3->id, $viewerIds);
        $this->assertNotContains($taskASubOfV2->id, $viewerIds);
        $this->assertNotContains($taskBPublic->id, $viewerIds);

        // 2. viewer 查自己：可见自己负责的私密任务
        $this->actingAsUser($viewer, ['userid' => [$viewer->userid]]);
        $selfIds = $extractIds($controller->task__easylists());
        $this->assertContains($taskViewerOwnPrivate->id, $selfIds);

        // 3. designated 查 teammate：可见 A Public 与 A Private 3，不可见 A Private 2 与 B Public
        $this->actingAsUser($designated, ['userid' => (string)$teammate->userid]);
        $designatedIds = $extractIds($controller->task__easylists());
        $this->assertContains($taskAPublic->id, $designatedIds);
        $this->assertContains($taskAPrivate3->id, $designatedIds);
        $this->assertNotContains($taskAPrivate2->id, $designatedIds);
        $this->assertNotContains($taskBPublic->id, $designatedIds);

        // 4. 项目管理员 deputyA 查 teammate：可见项目 A 全部任务（含私密与子任务），但仍不可见跨项目 B Public
        $this->actingAsUser($deputyA, ['userid' => (string)$teammate->userid]);
        $deputyIds = $extractIds($controller->task__easylists());
        $this->assertContains($taskAPublic->id, $deputyIds);
        $this->assertContains($taskAPrivate2->id, $deputyIds);
        $this->assertContains($taskAPrivate3->id, $deputyIds);
        $this->assertContains($taskASubOfV2->id, $deputyIds);
        $this->assertNotContains($taskBPublic->id, $deputyIds);

        // 5. 完全跨项目的 ownerB 查 viewer：返回空（不能探测 viewer 的任何任务）
        $this->actingAsUser($ownerB, ['userid' => (string)$viewer->userid]);
        $crossIds = $extractIds($controller->task__easylists());
        $this->assertSame([], $crossIds);

        // 6. 带 timerange 与 taskid 排除参数（模拟前端 TaskExistTips.vue 真实请求）
        $this->actingAsUser($viewer, [
            'userid' => [$teammate->userid],
            'timerange' => [$start->toDateTimeString(), $end->toDateTimeString()],
            'taskid' => (string)$taskAPublic->id,
        ]);
        $excludedIds = $extractIds($controller->task__easylists());
        $this->assertNotContains($taskAPublic->id, $excludedIds);
        $this->assertNotContains($taskAPrivate2->id, $excludedIds);
        $this->assertNotContains($taskBPublic->id, $excludedIds);
    }

    public function test_private_task_creator_not_locked_out_and_removed_creator_blocked(): void
    {
        $projectOwner = $this->makeUser('cr_powner');
        $creator = $this->makeUser('cr_creator');
        $subCreator = $this->makeUser('cr_subcreator');
        $assignee = $this->makeUser('cr_assignee');
        $ordinary = $this->makeUser('cr_ordinary');

        $project = $this->makeProject('Creator Visibility Project', $projectOwner);
        $this->addProjectMember($project->id, $creator);
        $this->addProjectMember($project->id, $subCreator);
        $this->addProjectMember($project->id, $assignee);
        $this->addProjectMember($project->id, $ordinary);

        // creator 创建 visibility=2 和 visibility=3 私密任务，未把自己加为负责人/协助人/指定可见人
        $taskV2 = $this->makeTask($project, $creator, ['name' => 'Creator Private V2', 'visibility' => 2]);
        $this->addTaskMember($taskV2, $assignee, 1);

        $taskV3 = $this->makeTask($project, $creator, ['name' => 'Creator Private V3', 'visibility' => 3]);
        $this->addTaskMember($taskV3, $assignee, 1);

        // 在 taskV2 下由 subCreator 创建子任务（仅指派给 assignee）
        $subTask = $this->makeTask($project, $subCreator, [
            'parent_id' => $taskV2->id,
            'name' => 'Subtask Created By Another',
            'visibility' => 2,
        ]);
        $this->addTaskMember($subTask, $assignee, 1);

        // 1. 创建人本人（仍在项目内）对主任务 v2/v3 及子任务均可见（canBeViewedBy 与 scopeVisibleTo 一致）
        $this->assertTrue($taskV2->canBeViewedBy($creator));
        $this->assertTrue($taskV3->canBeViewedBy($creator));
        $this->assertTrue($subTask->canBeViewedBy($creator));
        $this->assertTrue($subTask->canBeViewedBy($subCreator));
        $this->assertFalse($taskV2->canBeViewedBy($ordinary));
        $this->assertFalse($subTask->canBeViewedBy($ordinary));

        $creatorVisibleIds = ProjectTask::whereIn('id', [$taskV2->id, $taskV3->id, $subTask->id])
            ->visibleTo($creator)
            ->pluck('id')
            ->map(fn($v) => intval($v))
            ->all();
        $this->assertContains($taskV2->id, $creatorVisibleIds);
        $this->assertContains($taskV3->id, $creatorVisibleIds);
        $this->assertContains($subTask->id, $creatorVisibleIds);

        $subCreatorVisibleIds = ProjectTask::whereIn('id', [$taskV2->id, $subTask->id])
            ->visibleTo($subCreator)
            ->pluck('id')
            ->map(fn($v) => intval($v))
            ->all();
        $this->assertContains($subTask->id, $subCreatorVisibleIds);
        $this->assertNotContains($taskV2->id, $subCreatorVisibleIds);

        // userTask 对未加负责人的创建人正常放行
        $this->actingAsUser($creator, ['task_id' => $taskV2->id]);
        $this->assertSame($taskV2->id, ProjectTask::userTask($taskV2->id)->id);

        // 2. 创建人被移出项目后立即丧失可见性
        ProjectUser::whereProjectId($project->id)->whereUserid($creator->userid)->delete();
        $this->assertFalse($taskV2->canBeViewedBy($creator));
        $this->assertFalse($taskV3->canBeViewedBy($creator));
        $this->assertFalse($subTask->canBeViewedBy($creator));
        $this->assertSame(
            [],
            ProjectTask::whereIn('id', [$taskV2->id, $taskV3->id, $subTask->id])
                ->visibleTo($creator)
                ->pluck('id')
                ->all()
        );
    }

    public function test_search_task_lists_dialog_ai_and_agent_service_enforce_visibility(): void
    {
        $projectOwner = $this->makeUser('s11_powner');
        $creator = $this->makeUser('s11_creator');
        $taskOwner = $this->makeUser('s11_towner');
        $designated = $this->makeUser('s11_designated');
        $ordinary = $this->makeUser('s11_ordinary');
        $deptOwner = $this->makeUser('s11_dept_owner');

        $project = $this->makeProject('S11 Visibility Project', $projectOwner);
        $this->addProjectMember($project->id, $creator);
        $this->addProjectMember($project->id, $taskOwner);
        $this->addProjectMember($project->id, $designated);
        $this->addProjectMember($project->id, $ordinary);

        // 构造部门负责人只读视角：deptOwner 管理 taskOwner，不属于该项目
        $dept = UserDepartment::createInstance([
            'name' => 'S11Dept_' . bin2hex(random_bytes(3)),
            'owner_userid' => $deptOwner->userid,
        ]);
        $dept->save();
        UserDepartmentMember::addMember((int)$dept->id, (int)$taskOwner->userid);

        $keyword = 'S11KW_' . bin2hex(random_bytes(4));

        $publicTask = $this->makeTask($project, $taskOwner, ['name' => "{$keyword} Public", 'visibility' => 1]);
        $this->addTaskMember($publicTask, $taskOwner, 1);

        $privateV2 = $this->makeTask($project, $creator, ['name' => "{$keyword} Private V2", 'visibility' => 2]);
        $this->addTaskMember($privateV2, $taskOwner, 1);
        // 故意写入陈旧指定可见人，验证 visibility=2 不放行
        $this->addVisibilityUser($privateV2, $designated);

        $privateV3 = $this->makeTask($project, $taskOwner, ['name' => "{$keyword} Private V3", 'visibility' => 3]);
        $this->addTaskMember($privateV3, $taskOwner, 1);
        $this->addVisibilityUser($privateV3, $designated);

        // 私密父任务(v2)下库表残留 visibility=1 的子任务
        $subOfPrivateV2 = $this->makeTask($project, $taskOwner, [
            'parent_id' => $privateV2->id,
            'name' => "{$keyword} Sub Of V2",
            'visibility' => 1,
        ]);
        $this->addTaskMember($subOfPrivateV2, $taskOwner, 1);

        // 1. SearchController::task()（MySQL 回退路径）：普通成员搜不出私密任务及私密父任务下的子任务
        $searchController = new SearchController();
        $this->actingAsUser($ordinary, ['key' => $keyword, 'take' => 20], '/api/search/task');
        RequestContext::save('app_installed_search', false);
        $searchRes = $searchController->task();
        $this->assertSame(1, $searchRes['ret']);
        $ordinarySearchIds = array_map(static fn($row) => intval($row['id']), $searchRes['data']);
        $this->assertContains($publicTask->id, $ordinarySearchIds);
        $this->assertNotContains($privateV2->id, $ordinarySearchIds);
        $this->assertNotContains($privateV3->id, $ordinarySearchIds);
        $this->assertNotContains($subOfPrivateV2->id, $ordinarySearchIds);

        // 创建人搜得出自己创建的 privateV2 和其子任务，搜不出别人创建的 privateV3
        $this->actingAsUser($creator, ['key' => $keyword, 'take' => 20], '/api/search/task');
        RequestContext::save('app_installed_search', false);
        $creatorSearchIds = array_map(static fn($row) => intval($row['id']), $searchController->task()['data']);
        $this->assertContains($publicTask->id, $creatorSearchIds);
        $this->assertContains($privateV2->id, $creatorSearchIds);
        $this->assertContains($subOfPrivateV2->id, $creatorSearchIds);
        $this->assertNotContains($privateV3->id, $creatorSearchIds);

        // 2. ProjectController::task__lists()：过滤父任务私密但子任务 visibility=1 的残留记录
        $projectController = new ProjectController();
        $extractListIds = static function (array $res): array {
            $items = $res['data']['data'] ?? [];
            return array_values(array_map(static fn($row) => intval($row['id']), $items));
        };

        $listParams = [
            'project_id' => $project->id,
            'timerange' => [0, 0],
            'keys' => ['name' => '', 'tag' => '', 'status' => ''],
        ];

        $this->actingAsUser($ordinary, $listParams, '/api/project/task/lists');
        $ordinaryListIds = $extractListIds($projectController->task__lists());
        $this->assertContains($publicTask->id, $ordinaryListIds);
        $this->assertNotContains($privateV2->id, $ordinaryListIds);
        $this->assertNotContains($privateV3->id, $ordinaryListIds);
        $this->assertNotContains($subOfPrivateV2->id, $ordinaryListIds);

        // 创建人（未加负责人）在 task__lists 中可见自己创建的 privateV2 及其子任务
        $this->actingAsUser($creator, $listParams, '/api/project/task/lists');
        $creatorListIds = $extractListIds($projectController->task__lists());
        $this->assertContains($privateV2->id, $creatorListIds);
        $this->assertContains($subOfPrivateV2->id, $creatorListIds);
        $this->assertNotContains($privateV3->id, $creatorListIds);

        // 部门负责人只读视角：仅见公开任务，不泄漏私密任务及私密父任务下的 visibility=1 子任务
        $this->actingAsUser($deptOwner, $listParams, '/api/project/task/lists');
        $deptListIds = $extractListIds($projectController->task__lists());
        $this->assertContains($publicTask->id, $deptListIds);
        $this->assertNotContains($privateV2->id, $deptListIds);
        $this->assertNotContains($privateV3->id, $deptListIds);
        $this->assertNotContains($subOfPrivateV2->id, $deptListIds);

        // 3. DialogController::msg__send_ai_assistant()：改用 canBeViewedBy 拦截无权成员、私密子任务与 v2 陈旧指定人
        $dialogController = new DialogController();
        foreach ([$privateV2, $privateV3, $subOfPrivateV2] as $blockedTask) {
            $this->actingAsUser($ordinary, [
                'task_id' => $blockedTask->id,
                'text' => 'probe message',
            ], '/api/dialog/msg/send_ai_assistant', 'POST');
            $resp = $dialogController->msg__send_ai_assistant();
            $this->assertSame(0, $resp['ret']);
            $this->assertSame('没有权限操作此任务', $resp['msg']);
        }
        $this->actingAsUser($designated, [
            'task_id' => $privateV2->id,
            'text' => 'probe stale designated on v2',
        ], '/api/dialog/msg/send_ai_assistant', 'POST');
        $staleResp = $dialogController->msg__send_ai_assistant();
        $this->assertSame(0, $staleResp['ret']);
        $this->assertSame('没有权限操作此任务', $staleResp['msg']);

        // 4. AgentService::enrichCustomFieldsContext()：无权用户不得将私密任务自定义字段注入 AI 上下文
        $now = Carbon::now();
        $fieldId = ProjectField::insertGetId([
            'project_id' => $project->id,
            'name' => '机密合同金额',
            'type' => ProjectField::TYPE_TEXT,
            'config' => json_encode([]),
            'is_required' => 0,
            'show_in_card' => 0,
            'show_in_table' => 0,
            'sort' => 1,
            'userid' => $projectOwner->userid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        ProjectTaskFieldValue::insert([
            'project_id' => $project->id,
            'task_id' => $privateV2->id,
            'field_id' => $fieldId,
            'value_json' => json_encode('999万机密报价', JSON_UNESCAPED_UNICODE),
            'value_text' => '999万机密报价',
            'updated_userid' => $taskOwner->userid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $conversation = new AiConversation();
        $conversation->scope = 'task';
        $conversation->scope_ref = (string) $privateV2->id;

        $enrichMethod = new ReflectionMethod(AgentService::class, 'enrichCustomFieldsContext');
        $enrichMethod->setAccessible(true);

        $ordinaryCtx = $enrichMethod->invoke(null, $ordinary, $conversation, ['task_id' => $privateV2->id]);
        $this->assertArrayNotHasKey('task_custom_fields', $ordinaryCtx ?? []);

        $findFieldDisplay = static function (?array $ctx, int $targetFieldId): ?string {
            foreach (($ctx['task_custom_fields'] ?? []) as $item) {
                if (intval($item['field_id'] ?? 0) === $targetFieldId) {
                    return $item['display'] ?? null;
                }
            }
            return null;
        };

        $ownerCtx = $enrichMethod->invoke(null, $taskOwner, $conversation, ['task_id' => $privateV2->id]);
        $this->assertArrayHasKey('task_custom_fields', $ownerCtx ?? []);
        $this->assertSame('999万机密报价', $findFieldDisplay($ownerCtx, $fieldId));

        $creatorCtx = $enrichMethod->invoke(null, $creator, $conversation, ['task_id' => $privateV2->id]);
        $this->assertArrayHasKey('task_custom_fields', $creatorCtx ?? []);
        $this->assertSame('999万机密报价', $findFieldDisplay($creatorCtx, $fieldId));
    }
}
