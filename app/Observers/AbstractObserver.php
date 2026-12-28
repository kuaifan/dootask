<?php

namespace App\Observers;

use App\Services\RequestContext;
use App\Tasks\ManticoreSyncTask;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class AbstractObserver
{
    /**
     * 任务去重窗口时间（秒）
     * 同一个非实时权限类的 action+id 在此时间内只投递一次
     */
    private const DEDUP_WINDOW = 10;

    /**
     * 实时权限与任务索引同步动作：不走跨请求 10s Cache 去重，
     * 防止短时间内修改任务负责人/成员/可见性/项目角色时后一次变更被吞导致索引权限滞留旧值
     */
    private const NO_CACHE_DEDUP_ACTIONS = [
        'task_sync',
        'task_delete',
        'update_task_allowed_users',
        'cascade_project_users',
        'update_project_allowed_users',
        'update_file_allowed_users',
        'update_dialog_allowed_users',
    ];

    /**
     * 投递异步任务（Manticore 同步任务自动延迟到事务提交后执行，避免读到未提交旧数据）
     *
     * @param mixed $task
     * @return void
     */
    public static function taskDeliver($task)
    {
        if (!app()->bound('swoole')) {
            return;
        }

        if ($task instanceof ManticoreSyncTask) {
            self::deliverManticoreTask($task);
            return;
        }

        Task::deliver($task);
    }

    /**
     * 事务安全的 Manticore 同步任务投递：
     * 1. 若当前在事务中，通过 DB::afterCommit 在提交后再投递（回滚不投递）；
     * 2. 顶层事务内按 (action, id) 合并重复投递，保证单次事务多条写操作只触发一次最终态同步；
     * 3. 权限/任务类动作跳过 10s 跨请求 Cache 去重，避免连续操作后权限索引滞留旧值。
     */
    private static function deliverManticoreTask(ManticoreSyncTask $task): void
    {
        $action = $task->getAction();
        $dataId = $task->getDataId();
        $dedupKey = ($action && $dataId) ? "{$action}:{$dataId}" : null;

        $deliverNow = static function () use ($task, $action, $dedupKey): void {
            if (!app()->bound('swoole')) {
                return;
            }
            if ($dedupKey !== null && !in_array($action, self::NO_CACHE_DEDUP_ACTIONS, true)) {
                $cacheKey = "manticore_task:{$dedupKey}";
                if (Cache::has($cacheKey)) {
                    return;
                }
                Cache::put($cacheKey, true, self::DEDUP_WINDOW);
            }
            Task::deliver($task);
        };

        $txLevel = DB::transactionLevel();
        if ($txLevel <= 0) {
            $deliverNow();
            return;
        }

        // 顶层事务内按 (action, id) 去重合并，并在 commit / rollback 时精确清理
        if ($txLevel === 1 && $dedupKey !== null) {
            $requestId = RequestContext::getCurrentRequestId();
            $pending = RequestContext::get('manticore_pending_tx_tasks', [], $requestId);
            if (!is_array($pending)) {
                $pending = [];
            }
            if (!empty($pending[$dedupKey])) {
                return;
            }
            $pending[$dedupKey] = true;
            RequestContext::set('manticore_pending_tx_tasks', $pending, $requestId);

            $clearPending = static function () use ($dedupKey, $requestId): void {
                $map = RequestContext::get('manticore_pending_tx_tasks', [], $requestId);
                if (is_array($map) && array_key_exists($dedupKey, $map)) {
                    unset($map[$dedupKey]);
                    RequestContext::set('manticore_pending_tx_tasks', $map, $requestId);
                }
            };

            DB::afterRollBack($clearPending);
            DB::afterCommit(static function () use ($clearPending, $deliverNow): void {
                $clearPending();
                $deliverNow();
            });
            return;
        }

        DB::afterCommit($deliverNow);
    }
}
