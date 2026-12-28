<?php

namespace App\Observers;

use App\Models\User;
use App\Module\Apps;
use App\Module\Badge;
use App\Tasks\AppUserHookTask;
use App\Tasks\ManticoreSyncTask;
use Illuminate\Support\Facades\DB;

class UserObserver extends AbstractObserver
{
    /**
     * 搜索相关字段（Manticore 同步）
     */
    private static array $searchableFields = [
        'nickname', 'email', 'profession', 'introduction', 'disable_at'
    ];

    /**
     * 需要监控并触发 user_update hook 的字段
     */
    private static array $hookMonitoredFields = [
        'email', 'tel', 'nickname', 'profession',
        'birthday', 'address', 'introduction'
    ];

    /**
     * 先采集纯数组快照，再注册 DB::afterCommit，在事务提交后通过 Swoole Task 异步投递。
     * 若当前不在事务中，DB::afterCommit 会立即执行投递；若事务回滚，则不会触发投递。
     *
     * @param User $user
     * @param string $hookName
     * @param string $eventType
     * @param array $changedFields
     * @return void
     */
    private static function deliverUserHookAfterCommit(
        User $user,
        string $hookName,
        string $eventType = '',
        array $changedFields = []
    ): void {
        $payload = Apps::buildUserHookPayload($user, $eventType, $changedFields);
        DB::afterCommit(static function () use ($hookName, $payload) {
            if (app()->bound('swoole')) {
                self::taskDeliver(new AppUserHookTask($hookName, $payload));
                return;
            }
            // 非 Swoole 环境（artisan / 批量导入等）同步回退投递，避免静默丢弃 Hook
            Apps::sendUserHookPayload($hookName, $payload);
        });
    }

    /**
     * 成员部门关系变更时显式派发 user_update hook（department 已迁至 user_department_members 表）
     *
     * @param User|int $user
     * @return void
     */
    public static function dispatchDepartmentUpdated(User|int $user): void
    {
        if (is_int($user)) {
            $user = User::whereUserid($user)->first();
        }
        if (!$user || $user->bot) {
            return;
        }
        $currentUserid = User::userid();
        $eventType = ($currentUserid > 0 && $currentUserid === $user->userid)
            ? 'profile_update'
            : 'admin_update';
        self::deliverUserHookAfterCommit($user, 'user_update', $eventType, ['department']);
    }

    /**
     * Handle the User "created" event.
     *
     * @param  \App\Models\User  $user
     * @return void
     */
    public function created(User $user)
    {
        // 机器人账号不同步
        if ($user->bot) {
            return;
        }
        self::taskDeliver(new ManticoreSyncTask('user_sync', $user->toArray()));
    }

    /**
     * Handle the User "updated" event.
     *
     * @param  \App\Models\User  $user
     * @return void
     */
    public function updated(User $user)
    {
        // 机器人账号不处理
        if ($user->bot) {
            return;
        }

        // 检查是否有搜索相关字段变化（Manticore 同步）
        $isDirty = false;
        foreach (self::$searchableFields as $field) {
            if ($user->isDirty($field)) {
                $isDirty = true;
                break;
            }
        }

        if ($isDirty) {
            // 如果用户被禁用，删除索引；否则更新索引
            if ($user->disable_at) {
                self::taskDeliver(new ManticoreSyncTask('user_delete', ['userid' => $user->userid]));
            } else {
                self::taskDeliver(new ManticoreSyncTask('user_sync', $user->toArray()));
            }
        }

        // 检测 onboard/offboard 场景（disable_at 变化）
        if ($user->isDirty('disable_at')) {
            $originalDisableAt = $user->getOriginal('disable_at');
            $currentDisableAt = $user->disable_at;

            if ($originalDisableAt && !$currentDisableAt) {
                // disable_at 从有值变为 null → 取消离职 (restore)
                self::deliverUserHookAfterCommit($user, 'user_onboard', 'restore');
            } elseif (!$originalDisableAt && $currentDisableAt) {
                // disable_at 从 null 变为有值 → 离职 (offboarded)
                self::deliverUserHookAfterCommit($user, 'user_offboard', 'offboarded');
                // 离职清除该用户全部应用角标（事务提交后执行，避免回滚时误清）
                $userid = (int)$user->userid;
                DB::afterCommit(static function () use ($userid) {
                    Badge::clearByUser($userid);
                });
            }
            return;
        }

        // 排除仅 identity 变化的场景
        if ($user->isDirty('identity')) {
            return;
        }

        // 检测监控字段变更，触发 user_update hook
        $changedFields = [];
        foreach (self::$hookMonitoredFields as $field) {
            if ($user->isDirty($field)) {
                $changedFields[] = $field;
            }
        }

        if (!empty($changedFields)) {
            // 判断是用户自己修改还是管理员修改
            $currentUserid = User::userid();
            $eventType = ($currentUserid > 0 && $currentUserid === $user->userid)
                ? 'profile_update'
                : 'admin_update';
            self::deliverUserHookAfterCommit($user, 'user_update', $eventType, $changedFields);
        }
    }

    /**
     * Handle the User "deleted" event.
     *
     * @param  \App\Models\User  $user
     * @return void
     */
    public function deleted(User $user)
    {
        // Manticore 索引删除
        self::taskDeliver(new ManticoreSyncTask('user_delete', ['userid' => $user->userid]));

        // 触发 user_offboard (delete) hook
        if (!$user->bot) {
            self::deliverUserHookAfterCommit($user, 'user_offboard', 'delete');
        }

        // 清除该用户全部应用角标（事务提交后执行，避免回滚时误清）
        $userid = (int)$user->userid;
        DB::afterCommit(static function () use ($userid) {
            Badge::clearByUser($userid);
        });
    }
}

