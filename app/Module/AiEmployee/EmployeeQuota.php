<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use Illuminate\Support\Facades\Cache;

/**
 * 员工每人每天的运行次数上限
 *
 * 默认按员工的 run_limit；例外名单（run_limit_rules）里命中的部门或成员另算，同时命中多条取最宽松的。
 * 不限时也计数，当天改成有上限时才算得准。
 */
class EmployeeQuota
{
    /** 剩余次数不多于这个数时在回复里提示 */
    public const HINT_LEFT = 3;

    /**
     * 这个成员的上限，0 为不限
     *
     * @param AiEmployee $employee
     * @param int $userid
     * @param int[] $departmentIds 成员所在部门及其所有上级部门
     * @return int
     */
    public static function limitFor(AiEmployee $employee, int $userid, array $departmentIds): int
    {
        $matched = [];
        foreach ($employee->run_limit_rules as $rule) {
            if (in_array($userid, $rule['userids'], true) || array_intersect($rule['departments'], $departmentIds)) {
                $matched[] = $rule['limit'];
            }
        }
        if (!$matched) {
            return $employee->run_limit;
        }
        return in_array(0, $matched, true) ? 0 : max($matched);
    }

    /**
     * 先占一次，超了就拒绝并记一笔「被上限拦下」
     *
     * @return array{key: string, left: int|null} 计数键（运行没起来时用来退回）、今天还剩几次（不限为 null）
     */
    public static function take(AiEmployee $employee, User $user, string $feature): array
    {
        $userid = intval($user->userid);
        $limit = self::limitFor($employee, $userid, EmployeeAccess::departmentIds($user));
        $key = self::key($employee, $userid);
        Cache::add($key, 0, now()->addDay());
        $count = intval(Cache::increment($key));
        if ($limit > 0 && $count > $limit) {
            Cache::decrement($key);
            self::reject($employee, $userid, $feature);
        }
        return ['key' => $key, 'left' => $limit > 0 ? $limit - $count : null];
    }

    /**
     * 发问前先看今天是否已用完，用完就不留下没人回的提问（真正占用仍在 take）
     */
    public static function assertLeft(AiEmployee $employee, User $user, string $feature): void
    {
        $userid = intval($user->userid);
        $today = self::today($employee, $userid, EmployeeAccess::departmentIds($user));
        if ($today['limit'] > 0 && $today['left'] === 0) {
            self::reject($employee, $userid, $feature);
        }
    }

    /**
     * 运行没起来，退回占的一次
     */
    public static function giveBack(string $key): void
    {
        Cache::decrement($key);
    }

    /**
     * 今天的上限和剩余（成员首页用）
     *
     * @return array{limit: int, left: int} limit 为 0 表示不限
     */
    public static function today(AiEmployee $employee, int $userid, array $departmentIds): array
    {
        $limit = self::limitFor($employee, $userid, $departmentIds);
        $used = intval(Cache::get(self::key($employee, $userid), 0));
        return ['limit' => $limit, 'left' => $limit > 0 ? max(0, $limit - $used) : 0];
    }

    private static function reject(AiEmployee $employee, int $userid, string $feature): never
    {
        Usage::record($feature, intval($employee->userid), $userid, 0, true);
        throw new ApiException('今天找这个员工的次数已用完，请明天再试');
    }

    private static function key(AiEmployee $employee, int $userid): string
    {
        return "ai-employee-runs:{$employee->userid}:{$userid}:" . date('Ymd');
    }
}
