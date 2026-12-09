<?php

namespace App\Models;

use App\Observers\UserObserver;
use App\Services\RequestContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Facades\DB;

/**
 * 部门成员关系表（替代原 users.department 逗号分隔字段）
 *
 * @property int $id
 * @property int $department_id 部门ID
 * @property int $userid 用户ID
 * @property \Illuminate\Support\Carbon|null $created_at
 */
class UserDepartmentMember extends AbstractModel
{
    protected $table = 'user_department_members';

    public $timestamps = false;

    protected $fillable = [
        'department_id',
        'userid',
    ];

    /**
     * 获取单个用户所属的全部部门 ID（升序 int[]），同请求内复用 RequestContext 缓存。
     *
     * @param int $userid
     * @return int[]
     */
    public static function getUserDepartmentIds(int $userid): array
    {
        if ($userid <= 0) {
            return [];
        }
        $cacheKey = self::userCacheKey($userid);
        if (RequestContext::has($cacheKey)) {
            return RequestContext::get($cacheKey);
        }
        $ids = DB::table('user_department_members')
            ->where('userid', $userid)
            ->orderBy('department_id')
            ->pluck('department_id')
            ->map(fn($id) => (int)$id)
            ->all();

        return RequestContext::save($cacheKey, $ids);
    }

    /**
     * 批量获取多个用户所属的部门 ID 映射（[userid => int[]]），单条覆盖索引查询并回填请求缓存。
     *
     * @param array<int|string> $userids
     * @return array<int, int[]>
     */
    public static function getUsersDepartmentIds(array $userids): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $userids), fn($id) => $id > 0)));
        if (empty($ids)) {
            return [];
        }

        $result = [];
        $missing = [];
        foreach ($ids as $uid) {
            $cacheKey = self::userCacheKey($uid);
            if (RequestContext::has($cacheKey)) {
                $result[$uid] = RequestContext::get($cacheKey);
            } else {
                $result[$uid] = [];
                $missing[] = $uid;
            }
        }

        if (!empty($missing)) {
            $rows = DB::table('user_department_members')
                ->select(['userid', 'department_id'])
                ->whereIn('userid', $missing)
                ->orderBy('department_id')
                ->get();

            foreach ($rows as $row) {
                $result[(int)$row->userid][] = (int)$row->department_id;
            }
            foreach ($missing as $uid) {
                RequestContext::set(self::userCacheKey($uid), $result[$uid]);
            }
        }

        return $result;
    }

    /**
     * 为一批 User 模型预加载部门 ID（同时写入模型实例缓存与请求缓存，消除列表序列化 N+1）。
     *
     * @param iterable<mixed> $users
     * @return void
     */
    public static function preloadUsers(iterable $users): void
    {
        $models = [];
        $userids = [];
        foreach ($users as $user) {
            if ($user instanceof User && $user->userid > 0) {
                $models[] = $user;
                $userids[] = (int)$user->userid;
            }
        }
        if (empty($models)) {
            return;
        }
        $map = self::getUsersDepartmentIds($userids);
        foreach ($models as $user) {
            $user->setLoadedDepartmentIds($map[(int)$user->userid] ?? []);
        }
    }

    /**
     * 清除指定用户的请求级部门缓存与基础信息缓存。
     *
     * @param int|array<int|string> $userids
     * @return void
     */
    public static function invalidateUserCache(int|array $userids): void
    {
        $list = is_array($userids) ? $userids : [$userids];
        foreach ($list as $uid) {
            $uid = (int)$uid;
            if ($uid > 0) {
                RequestContext::set(self::userCacheKey($uid), null);
                RequestContext::set('userid2basic_' . $uid, null);
            }
        }
    }

    /**
     * 幂等添加单个成员到指定部门。
     *
     * @param int $departmentId
     * @param int $userid
     * @param bool $dispatchHook 是否在关系变化时派发 user_update hook
     * @return bool 仅当实际新增了关系时返回 true
     */
    public static function addMember(int $departmentId, int $userid, bool $dispatchHook = true): bool
    {
        if ($departmentId <= 0 || $userid <= 0) {
            return false;
        }
        $inserted = DB::table('user_department_members')->insertOrIgnore([
            'department_id' => $departmentId,
            'userid' => $userid,
        ]);
        if ($inserted > 0) {
            self::invalidateUserCache($userid);
            if ($dispatchHook) {
                UserObserver::dispatchDepartmentUpdated($userid);
            }
            return true;
        }
        return false;
    }

    /**
     * 批量幂等添加成员到指定部门，返回实际新增的 userid 列表。
     *
     * @param int $departmentId
     * @param array<int|string> $userids
     * @param bool $dispatchHook
     * @return int[]
     */
    public static function addMembers(int $departmentId, array $userids, bool $dispatchHook = true): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $userids), fn($id) => $id > 0)));
        if ($departmentId <= 0 || empty($ids)) {
            return [];
        }

        $existing = DB::table('user_department_members')
            ->where('department_id', $departmentId)
            ->whereIn('userid', $ids)
            ->pluck('userid')
            ->map(fn($id) => (int)$id)
            ->all();

        $toInsert = array_values(array_diff($ids, $existing));
        if (empty($toInsert)) {
            return [];
        }

        foreach (array_chunk($toInsert, 500) as $chunk) {
            $rows = array_map(fn(int $uid) => [
                'department_id' => $departmentId,
                'userid' => $uid,
            ], $chunk);
            DB::table('user_department_members')->insertOrIgnore($rows);
        }

        self::invalidateUserCache($toInsert);
        if ($dispatchHook) {
            $users = User::whereIn('userid', $toInsert)->get()->keyBy('userid');
            foreach ($toInsert as $uid) {
                if ($u = $users->get($uid)) {
                    UserObserver::dispatchDepartmentUpdated($u);
                }
            }
        }

        return $toInsert;
    }

    /**
     * 从指定部门移除单个成员。
     *
     * @param int $departmentId
     * @param int $userid
     * @param bool $dispatchHook
     * @return bool 仅当实际移除了关系时返回 true
     */
    public static function removeMember(int $departmentId, int $userid, bool $dispatchHook = true): bool
    {
        if ($departmentId <= 0 || $userid <= 0) {
            return false;
        }
        $deleted = DB::table('user_department_members')
            ->where('department_id', $departmentId)
            ->where('userid', $userid)
            ->delete();
        if ($deleted > 0) {
            self::invalidateUserCache($userid);
            if ($dispatchHook) {
                UserObserver::dispatchDepartmentUpdated($userid);
            }
            return true;
        }
        return false;
    }

    /**
     * 全量同步单个用户的所属部门，返回差异 ['joined' => int[], 'exited' => int[]]。
     *
     * @param int $userid
     * @param array<int|string> $departmentIds
     * @param bool $dispatchHook
     * @return array{joined: int[], exited: int[]}
     */
    public static function setUserDepartments(int $userid, array $departmentIds, bool $dispatchHook = true): array
    {
        if ($userid <= 0) {
            return ['joined' => [], 'exited' => []];
        }
        $targetIds = array_values(array_unique(array_filter(array_map('intval', $departmentIds), fn($id) => $id > 0)));
        $currentIds = DB::table('user_department_members')
            ->where('userid', $userid)
            ->pluck('department_id')
            ->map(fn($id) => (int)$id)
            ->all();

        $exited = array_values(array_diff($currentIds, $targetIds));
        $joined = array_values(array_diff($targetIds, $currentIds));

        if (!empty($exited)) {
            DB::table('user_department_members')
                ->where('userid', $userid)
                ->whereIn('department_id', $exited)
                ->delete();
        }
        if (!empty($joined)) {
            $rows = array_map(fn(int $deptId) => [
                'department_id' => $deptId,
                'userid' => $userid,
            ], $joined);
            DB::table('user_department_members')->insertOrIgnore($rows);
        }

        if (!empty($exited) || !empty($joined)) {
            self::invalidateUserCache($userid);
            if ($dispatchHook) {
                UserObserver::dispatchDepartmentUpdated($userid);
            }
        }

        return [
            'joined' => $joined,
            'exited' => $exited,
        ];
    }

    /**
     * 删除部门时清理其全部成员关系，返回受影响的 userid 列表。
     *
     * @param int $departmentId
     * @param bool $dispatchHook
     * @return int[]
     */
    public static function removeDepartment(int $departmentId, bool $dispatchHook = true): array
    {
        if ($departmentId <= 0) {
            return [];
        }
        $affectedUserids = DB::table('user_department_members')
            ->where('department_id', $departmentId)
            ->pluck('userid')
            ->map(fn($id) => (int)$id)
            ->all();

        if (empty($affectedUserids)) {
            return [];
        }

        DB::table('user_department_members')
            ->where('department_id', $departmentId)
            ->delete();

        self::invalidateUserCache($affectedUserids);
        if ($dispatchHook) {
            $users = User::whereIn('userid', $affectedUserids)->get()->keyBy('userid');
            foreach ($affectedUserids as $uid) {
                if ($u = $users->get($uid)) {
                    UserObserver::dispatchDepartmentUpdated($u);
                }
            }
        }

        return $affectedUserids;
    }

    /**
     * 注销删除用户时清理其全部部门成员关系。
     *
     * @param int $userid
     * @return void
     */
    public static function removeUser(int $userid): void
    {
        if ($userid <= 0) {
            return;
        }
        DB::table('user_department_members')->where('userid', $userid)->delete();
        self::invalidateUserCache($userid);
    }

    /**
     * 获取一批部门下的去重成员 userid 列表。
     *
     * @param array<int|string> $departmentIds
     * @param bool $activeOnly 为 true 时仅返回未禁用账号（disable_at IS NULL）
     * @return int[]
     */
    public static function getMemberUseridsByDepartments(array $departmentIds, bool $activeOnly = false): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $departmentIds), fn($id) => $id > 0)));
        if (empty($ids)) {
            return [];
        }
        $query = DB::table('user_department_members as m')
            ->whereIn('m.department_id', $ids);

        if ($activeOnly) {
            $query->join('users as u', 'u.userid', '=', 'm.userid')
                ->whereNull('u.disable_at');
        }

        return $query->distinct()
            ->pluck('m.userid')
            ->map(fn($id) => (int)$id)
            ->values()
            ->all();
    }

    /**
     * 为用户查询附加“未加入任何部门（默认部门）”条件。
     *
     * @param Builder|QueryBuilder $query
     * @param string $userColumn
     * @param string $boolean 'and' | 'or'
     * @return void
     */
    public static function applyNoDepartmentFilter($query, string $userColumn = 'users.userid', string $boolean = 'and'): void
    {
        $method = $boolean === 'or' ? 'orWhereNotExists' : 'whereNotExists';
        $query->{$method}(function ($sub) use ($userColumn) {
            $sub->select(DB::raw(1))
                ->from('user_department_members')
                ->whereColumn('user_department_members.userid', $userColumn);
        });
    }

    /**
     * 为用户查询附加“属于指定部门（任一）”条件。
     *
     * @param Builder|QueryBuilder $query
     * @param array<int|string> $departmentIds
     * @param string $userColumn
     * @param string $boolean 'and' | 'or'
     * @return void
     */
    public static function applyInDepartmentsFilter($query, array $departmentIds, string $userColumn = 'users.userid', string $boolean = 'and'): void
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $departmentIds), fn($id) => $id > 0)));
        if (empty($ids)) {
            if ($boolean !== 'or') {
                $query->whereRaw('1 = 0');
            }
            return;
        }
        $method = $boolean === 'or' ? 'orWhereExists' : 'whereExists';
        $query->{$method}(function ($sub) use ($ids, $userColumn) {
            $sub->select(DB::raw(1))
                ->from('user_department_members')
                ->whereColumn('user_department_members.userid', $userColumn)
                ->whereIn('user_department_members.department_id', $ids);
        });
    }

    private static function userCacheKey(int $userid): string
    {
        return 'udm:u:' . $userid;
    }
}
