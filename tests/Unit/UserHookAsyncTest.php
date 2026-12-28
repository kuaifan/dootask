<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Models\AbstractModel;
use App\Models\TaskWorker;
use App\Models\User;
use App\Models\UserDepartment;
use App\Models\UserDepartmentMember;
use App\Module\Apps;
use App\Module\Base;
use App\Services\RequestContext;
use App\Tasks\AbstractTask;
use App\Tasks\AppUserHookTask;
use Carbon\Carbon;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Illuminate\Contracts\Database\ModelIdentifier;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * Issue #309: 验证 UserObserver appstore Hook 异步化与事务边界语义。
 *
 * 注意：不使用 DatabaseTransactions，避免外层测试事务吞掉内层 commit 的 DB::afterCommit 触发；
 * 测试数据统一在 tearDown() 中清理。
 */
class UserHookAsyncTest extends TestCase
{
    /** @var array<int, mixed> */
    private array $deliveredTasks = [];

    /** @var int[] */
    private array $createdUserIds = [];

    /** @var int[] */
    private array $createdDepartmentIds = [];

    private mixed $originalAppKey = null;

    private int $maxTaskWorkerIdBefore = 0;

    protected function setUp(): void
    {
        parent::setUp();
        RequestContext::clean();
        $this->deliveredTasks = [];
        $this->createdUserIds = [];
        $this->createdDepartmentIds = [];
        $this->originalAppKey = config('app.key');
        $this->maxTaskWorkerIdBefore = (int) (DB::table('task_workers')->max('id') ?? 0);
        $this->bindFakeSwoole();
    }

    protected function tearDown(): void
    {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }

        app()->forgetInstance('swoole');
        config(['app.key' => $this->originalAppKey]);

        DB::table('task_workers')->where('id', '>', $this->maxTaskWorkerIdBefore)->delete();

        if (!empty($this->createdUserIds)) {
            DB::table('user_department_members')->whereIn('userid', $this->createdUserIds)->delete();
            DB::table('app_badges')->whereIn('userid', $this->createdUserIds)->delete();
            DB::table('user_deletes')->whereIn('userid', $this->createdUserIds)->delete();
            DB::table('users')->whereIn('userid', $this->createdUserIds)->delete();
        }
        if (!empty($this->createdDepartmentIds)) {
            DB::table('user_department_members')->whereIn('department_id', $this->createdDepartmentIds)->delete();
            DB::table('user_departments')->whereIn('id', $this->createdDepartmentIds)->delete();
        }

        RequestContext::clean();
        parent::tearDown();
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
     * @return AppUserHookTask[]
     */
    private function hookTasks(): array
    {
        return array_values(array_filter(
            $this->deliveredTasks,
            static fn ($task) => $task instanceof AppUserHookTask
        ));
    }

    /**
     * @param array<string, mixed> $overrides
     */
    private function createTestUser(array $overrides = []): User
    {
        $suffix = bin2hex(random_bytes(4));
        $user = User::createInstance(array_merge([
            'email' => "hook-async-{$suffix}@dootask.test",
            'nickname' => '测试成员' . substr($suffix, 0, 4),
            'identity' => ',admin,',
            'tel' => '1380000' . substr((string) hexdec(substr($suffix, 0, 4)), -4),
            'profession' => '后端工程师',
            'birthday' => '1995-06-15',
            'address' => '深圳市南山区',
            'introduction' => '测试个人简介',
            'bot' => 0,
        ], $overrides));
        $user->save();
        $this->createdUserIds[] = (int) $user->userid;
        return $user->fresh();
    }

    private function createTestDepartment(string $name): UserDepartment
    {
        $dept = UserDepartment::createInstance([
            'name' => $name,
            'parent_id' => 0,
            'owner_userid' => 0,
            'dialog_id' => 0,
        ]);
        $dept->save();
        $this->createdDepartmentIds[] = (int) $dept->id;
        return $dept;
    }

    private function assertPureArrayRecursive(mixed $value): void
    {
        $this->assertNotInstanceOf(Model::class, $value);
        $this->assertNotInstanceOf(ModelIdentifier::class, $value);
        if (is_array($value)) {
            foreach ($value as $item) {
                $this->assertPureArrayRecursive($item);
            }
            return;
        }
        $this->assertTrue(is_scalar($value) || $value === null, 'Payload must only contain scalars/arrays');
    }

    public function test_rollback_does_not_deliver_app_user_hook_task(): void
    {
        $user = $this->createTestUser();
        $dept = $this->createTestDepartment('研发回滚部');
        DB::table('app_badges')->insert([
            'app_id' => 'test_app_rollback',
            'menu_key' => 'main',
            'userid' => (int) $user->userid,
            'count' => 3,
            'dot' => 0,
            'updated_at' => Carbon::now()->toDateTimeString(),
        ]);
        $this->deliveredTasks = [];

        $rolledBack = false;
        try {
            AbstractModel::transaction(function () use ($user, $dept) {
                $user->nickname = '回滚后不应生效';
                $user->save();

                $user->disable_at = Carbon::now();
                $user->save();

                UserDepartmentMember::addMember((int) $dept->id, (int) $user->userid);

                $user->delete();

                throw new \RuntimeException('force rollback');
            });
        } catch (ApiException $e) {
            $rolledBack = true;
            $this->assertSame('force rollback', $e->getMessage());
        }

        $this->assertTrue($rolledBack);
        $this->assertCount(0, $this->hookTasks(), '事务回滚后不应投递任何 AppUserHookTask');
        $this->assertNotNull(User::find($user->userid), '事务回滚后用户记录应保持未删除');
        $this->assertSame(
            1,
            DB::table('app_badges')->where('userid', (int) $user->userid)->count(),
            '事务回滚后不应误清用户应用角标'
        );
    }

    public function test_update_delivers_pure_array_snapshot_only_after_commit(): void
    {
        $user = $this->createTestUser();
        $dept = $this->createTestDepartment('架构部');
        UserDepartmentMember::addMember((int) $dept->id, (int) $user->userid, false);
        $this->deliveredTasks = [];

        $insideTransactionCount = -1;
        AbstractModel::transaction(function () use ($user, &$insideTransactionCount) {
            $user->nickname = '更新后的昵称';
            $user->tel = '13912345678';
            $user->save();
            $insideTransactionCount = count($this->hookTasks());
        });

        $this->assertSame(0, $insideTransactionCount, '事务未提交前不应投递 AppUserHookTask');

        $tasks = $this->hookTasks();
        $this->assertCount(1, $tasks);

        $task = $tasks[0];
        $this->assertSame('user_update', $task->getHookName());

        $expectedPayload = Apps::buildUserHookPayload($user->fresh(), 'admin_update', ['tel', 'nickname']);
        $this->assertSame($expectedPayload, $task->getPayload());
        $this->assertSame([
            'id' => (string) $user->userid,
            'email' => (string) $user->email,
            'name' => '更新后的昵称',
            'role' => 'admin',
            'tel' => '13912345678',
            'profession' => '后端工程师',
            'birthday' => '1995-06-15',
            'address' => '深圳市南山区',
            'introduction' => '测试个人简介',
            'departments' => [
                ['id' => (string) $dept->id, 'name' => '架构部'],
            ],
        ], $task->getPayload()['user']);
        $this->assertPureArrayRecursive($task->getPayload());

        $unserialized = unserialize(serialize($task));
        $this->assertInstanceOf(AppUserHookTask::class, $unserialized);
        $this->assertSame($expectedPayload, $unserialized->getPayload());
    }

    public function test_offboard_and_restore_deliver_hook_only_after_commit(): void
    {
        $user = $this->createTestUser(['identity' => '']);
        DB::table('app_badges')->insert([
            'app_id' => 'test_app_offboard',
            'menu_key' => 'main',
            'userid' => (int) $user->userid,
            'count' => 2,
            'dot' => 0,
            'updated_at' => Carbon::now()->toDateTimeString(),
        ]);
        $this->deliveredTasks = [];

        $insideOffboardCount = -1;
        $insideBadgeCount = -1;
        AbstractModel::transaction(function () use ($user, &$insideOffboardCount, &$insideBadgeCount) {
            $user->disable_at = Carbon::now();
            $user->save();
            $insideOffboardCount = count($this->hookTasks());
            $insideBadgeCount = DB::table('app_badges')->where('userid', (int) $user->userid)->count();
        });

        $this->assertSame(0, $insideOffboardCount);
        $this->assertSame(1, $insideBadgeCount, '事务未提交前不应提前清除角标');
        $this->assertSame(0, DB::table('app_badges')->where('userid', (int) $user->userid)->count(), '事务提交后应清除离职用户角标');
        $tasks = $this->hookTasks();
        $this->assertCount(1, $tasks);
        $this->assertSame('user_offboard', $tasks[0]->getHookName());
        $this->assertSame('offboarded', $tasks[0]->getPayload()['event_type']);
        $this->assertSame([], $tasks[0]->getPayload()['changed_fields']);
        $this->assertSame('normal', $tasks[0]->getPayload()['user']['role']);
        $this->assertPureArrayRecursive($tasks[0]->getPayload());

        $this->deliveredTasks = [];
        $insideRestoreCount = -1;
        AbstractModel::transaction(function () use ($user, &$insideRestoreCount) {
            $user->disable_at = null;
            $user->save();
            $insideRestoreCount = count($this->hookTasks());
        });

        $this->assertSame(0, $insideRestoreCount);
        $restoreTasks = $this->hookTasks();
        $this->assertCount(1, $restoreTasks);
        $this->assertSame('user_onboard', $restoreTasks[0]->getHookName());
        $this->assertSame('restore', $restoreTasks[0]->getPayload()['event_type']);
        $this->assertSame([], $restoreTasks[0]->getPayload()['changed_fields']);
    }

    public function test_department_change_delivers_hook_only_after_commit(): void
    {
        $user = $this->createTestUser();
        $dept = $this->createTestDepartment('平台工程部');
        $this->deliveredTasks = [];

        $insideCount = -1;
        AbstractModel::transaction(function () use ($user, $dept, &$insideCount) {
            UserDepartmentMember::setUserDepartments((int) $user->userid, [(int) $dept->id]);
            $insideCount = count($this->hookTasks());
        });

        $this->assertSame(0, $insideCount);
        $tasks = $this->hookTasks();
        $this->assertCount(1, $tasks);
        $this->assertSame('user_update', $tasks[0]->getHookName());
        $this->assertSame('admin_update', $tasks[0]->getPayload()['event_type']);
        $this->assertSame(['department'], $tasks[0]->getPayload()['changed_fields']);
        $this->assertSame([
            ['id' => (string) $dept->id, 'name' => '平台工程部'],
        ], $tasks[0]->getPayload()['user']['departments']);
        $this->assertPureArrayRecursive($tasks[0]->getPayload());
    }

    public function test_delete_delivers_snapshot_only_after_commit_without_requerying_db(): void
    {
        $user = $this->createTestUser(['nickname' => '待删除成员']);
        $dept = $this->createTestDepartment('交付部');
        UserDepartmentMember::addMember((int) $dept->id, (int) $user->userid, false);
        DB::table('app_badges')->insert([
            'app_id' => 'test_app_delete',
            'menu_key' => 'main',
            'userid' => (int) $user->userid,
            'count' => 1,
            'dot' => 1,
            'updated_at' => Carbon::now()->toDateTimeString(),
        ]);
        $expectedUserId = (string) $user->userid;
        $expectedEmail = (string) $user->email;
        $this->deliveredTasks = [];

        $insideCount = -1;
        $insideBadgeCount = -1;
        AbstractModel::transaction(function () use ($user, &$insideCount, &$insideBadgeCount) {
            $user->delete();
            $insideCount = count($this->hookTasks());
            $insideBadgeCount = DB::table('app_badges')->where('userid', (int) $user->userid)->count();
        });

        $this->assertSame(0, $insideCount);
        $this->assertSame(1, $insideBadgeCount, '删除事务未提交前不应提前清除角标');
        $this->assertSame(0, DB::table('app_badges')->where('userid', (int) $expectedUserId)->count(), '删除事务提交后应清除角标');
        $this->assertNull(User::find((int) $expectedUserId), '用户应已从数据库删除');

        $tasks = $this->hookTasks();
        $this->assertCount(1, $tasks);
        $this->assertSame('user_offboard', $tasks[0]->getHookName());
        $this->assertSame('delete', $tasks[0]->getPayload()['event_type']);
        $this->assertSame([], $tasks[0]->getPayload()['changed_fields']);
        $this->assertSame($expectedUserId, $tasks[0]->getPayload()['user']['id']);
        $this->assertSame($expectedEmail, $tasks[0]->getPayload()['user']['email']);
        $this->assertSame('待删除成员', $tasks[0]->getPayload()['user']['name']);
        $this->assertSame([
            ['id' => (string) $dept->id, 'name' => '交付部'],
        ], $tasks[0]->getPayload()['user']['departments']);
        $this->assertPureArrayRecursive($tasks[0]->getPayload());
    }

    public function test_outside_transaction_delivers_immediately_and_missing_swoole_falls_back_sync(): void
    {
        $user = $this->createTestUser();
        $this->deliveredTasks = [];

        $user->profession = '资深工程师';
        $user->save();

        $tasks = $this->hookTasks();
        $this->assertCount(1, $tasks, '非事务场景下 DB::afterCommit 应立即投递');
        $this->assertSame(['profession'], $tasks[0]->getPayload()['changed_fields']);

        // 模拟 CLI / artisan / 导入命令无 swoole 绑定：同步回退调用 Apps::sendUserHookPayload()（置空 app.key 防止真实外网请求）
        app()->forgetInstance('swoole');
        config(['app.key' => '']);
        Log::spy();

        $user->profession = '首席工程师';
        $user->save();

        Log::shouldHaveReceived('info')
            ->with('[appstore_hook] APP_KEY is empty, skip dispatchUserHook', [])
            ->once();

        // 直接投递 AppUserHookTask 在无 swoole 环境下仍由 AbstractTask::task() 安全返回 false
        $directResult = Task::deliver(new AppUserHookTask('user_update', $tasks[0]->getPayload()));
        $this->assertFalse($directResult);
    }

    public function test_app_user_hook_task_extends_abstract_task_and_sends_payload(): void
    {
        $testAppKey = 'unit-test-app-key-issue-309';
        $user = $this->createTestUser(['nickname' => '中文回调测试']);
        $payload = Apps::buildUserHookPayload($user, 'offboarded');

        // 1. 确认 AppUserHookTask 继承 AbstractTask，handle() 自动清理 RequestContext 并写入 TaskWorker
        $originalTask = new AppUserHookTask('user_offboard', $payload);
        $this->assertInstanceOf(AbstractTask::class, $originalTask);

        $twidProp = new \ReflectionProperty(AbstractTask::class, 'twid');
        $twidProp->setAccessible(true);
        $twid = (int) $twidProp->getValue($originalTask);
        $this->assertGreaterThan(0, $twid, 'AbstractTask 构造应创建 TaskWorker 记录');

        config(['app.key' => '']);
        Log::spy();
        RequestContext::save('stale_task_worker_key', 'dirty');

        /** @var AppUserHookTask $task */
        $task = unserialize(serialize($originalTask));
        $task->handle();

        $this->assertFalse(RequestContext::has('stale_task_worker_key'), 'AbstractTask::handle 应在执行后清理 RequestContext');
        Log::shouldHaveReceived('info')
            ->with('[appstore_hook] APP_KEY is empty, skip dispatchUserHook', [])
            ->once();
        $workerRow = TaskWorker::find($twid);
        $this->assertNotNull($workerRow);
        $this->assertNotNull($workerRow->start_at);

        $task->finish();
        $this->assertNull(TaskWorker::find($twid), 'AbstractTask::finish 应清理已完成的 TaskWorker 记录');

        // 2. 验证 Apps::sendUserHookPayload 与 Apps::dispatchUserHook 构造正确的 URL / Headers / Body（通过显式 callable 参数，不依赖容器后门）
        config(['app.key' => $testAppKey]);
        $captured = [];
        $sender = static function (string $url, string $body, array $headers, int $timeout) use (&$captured) {
            $captured[] = [
                'url' => $url,
                'body' => $body,
                'headers' => $headers,
                'timeout' => $timeout,
            ];
            return Base::retSuccess('200', 'ok');
        };

        Apps::sendUserHookPayload('user_offboard', $payload, $sender);
        $this->assertCount(1, $captured);
        $this->assertSame('http://appstore/api/v1/internal/hooks/user_offboard', $captured[0]['url']);
        $this->assertSame(5, $captured[0]['timeout']);
        $this->assertSame([
            'Content-Type' => 'application/json',
            'Authorization' => 'Bearer ' . md5($testAppKey),
            'Version' => Base::getVersion(),
        ], $captured[0]['headers']);
        $this->assertStringContainsString('中文回调测试', $captured[0]['body']);
        $this->assertSame($payload, json_decode($captured[0]['body'], true));

        // 确认原 Apps::dispatchUserHook 保持 100% 向后兼容
        $captured = [];
        Apps::dispatchUserHook($user, 'user_offboard', 'offboarded', [], $sender);
        $this->assertCount(1, $captured);
        $this->assertSame('http://appstore/api/v1/internal/hooks/user_offboard', $captured[0]['url']);
        $this->assertSame($payload, json_decode($captured[0]['body'], true));
    }
}
