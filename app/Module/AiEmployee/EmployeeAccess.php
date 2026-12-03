<?php

namespace App\Module\AiEmployee;

use App\Models\AiEmployee;
use App\Models\User;
use App\Models\UserDepartment;

/**
 * 员工的工作范围：谁能用、能不能在群里被 @、能不能放进项目、能不能被指派任务
 *
 * 只决定员工对谁露出、替谁干活；能看到什么数据仍以发起人的权限为准。
 */
class EmployeeAccess
{
    public const USERS_ALL = 'all';
    public const USERS_CUSTOM = 'custom';

    /**
     * @param AiEmployee $employee
     * @param int $userid
     * @param array $departmentIds 成员所在部门及其所有上级部门
     * @return bool
     */
    public static function canUse(AiEmployee $employee, int $userid, array $departmentIds): bool
    {
        if (!$employee->isActive() || $userid <= 0) {
            return false;
        }
        $users = $employee->scope['users'] ?? [];
        $type = $users['type'] ?? '';
        if ($type === self::USERS_ALL) {
            return true;
        }
        if ($type !== self::USERS_CUSTOM) {
            return false;
        }
        return in_array($userid, array_map('intval', $users['userids'] ?? []), true)
            || array_intersect(array_map('intval', $users['departments'] ?? []), array_map('intval', $departmentIds)) !== [];
    }

    public static function canMention(AiEmployee $employee): bool
    {
        return !empty($employee->scope['mention']);
    }

    public static function canJoinProject(AiEmployee $employee): bool
    {
        return $employee->isActive() && !empty($employee->scope['project']);
    }

    public static function canTakeTask(AiEmployee $employee): bool
    {
        return $employee->isActive() && !empty($employee->scope['task']);
    }

    /**
     * 成员所在部门及其所有上级部门：范围选了上级部门时，下级部门的成员也能用
     *
     * @param User $user
     * @return int[]
     */
    public static function departmentIds(User $user): array
    {
        $ids = [];
        foreach (UserDepartment::whereIn('id', $user->department)->get() as $department) {
            foreach ($department->parents() as $item) {
                $ids[] = intval($item->id);
            }
        }
        return array_values(array_unique($ids));
    }
}
