<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\UserDepartment;
use App\Models\UserDepartmentMember;
use App\Module\ContactsDepartment;
use App\Services\RequestContext;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class UserDepartmentMemberTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        RequestContext::clean();
    }

    private function makeUser(string $tag): User
    {
        $email = "udm_{$tag}_" . uniqid() . '@test.local';
        $user = User::createInstance([
            'email' => $email,
            'userimg' => '',
            'nickname' => '测试员' . substr(md5($email), 0, 4),
            'profession' => '',
            'password' => md5('123456'),
            'bot' => 0,
        ]);
        $user->save();
        return $user;
    }

    private function makeDept(string $name, int $parentId = 0, int $ownerUserid = 0): UserDepartment
    {
        $dept = UserDepartment::createInstance([
            'name' => $name,
            'parent_id' => $parentId,
            'owner_userid' => $ownerUserid,
            'dialog_id' => 0,
        ]);
        $dept->save();
        return $dept;
    }

    public function test_schema_migrated_and_users_department_column_removed(): void
    {
        $this->assertTrue(Schema::hasTable('user_department_members'));
        $this->assertFalse(Schema::hasColumn('users', 'department'));
    }

    public function test_member_crud_idempotency_and_more_than_ten_departments(): void
    {
        $user = $this->makeUser('many');
        $depts = [];
        for ($i = 1; $i <= 15; $i++) {
            $depts[] = $this->makeDept("多部门{$i}", 0, $i === 1 ? $user->userid : 0);
        }
        $deptIds = array_map(fn($d) => (int)$d->id, $depts);
        sort($deptIds);

        // 写入 15 个部门（超过旧版 10 个上限）
        $diff = UserDepartmentMember::setUserDepartments((int)$user->userid, $deptIds, false);
        $this->assertCount(15, $diff['joined']);
        $this->assertSame([], $diff['exited']);

        // 幂等重复加入不重复写行
        $this->assertFalse(UserDepartmentMember::addMember($deptIds[0], (int)$user->userid, false));

        // 读取 $user->department 返回全部 15 个部门 ID，且 toArray() 自动包含 department 字段
        $fresh = User::find($user->userid);
        $this->assertSame($deptIds, $fresh->department);
        $this->assertSame($deptIds, $fresh->toArray()['department']);

        // getDepartmentName() 返回全部 15 个部门名称（不再截断为 10 个）
        $names = explode(', ', $fresh->getDepartmentName());
        $this->assertCount(15, $names);
        $this->assertStringEndsWith(' (M)', $names[0]);

        // 差量同步：保留前 3 个，移除后 12 个
        $keepIds = array_slice($deptIds, 0, 3);
        $diff2 = UserDepartmentMember::setUserDepartments((int)$user->userid, $keepIds, false);
        $this->assertSame([], $diff2['joined']);
        $this->assertCount(12, $diff2['exited']);
        $this->assertSame($keepIds, User::find($user->userid)->department);

        // 删除单个部门清理成员关系
        $affected = UserDepartmentMember::removeDepartment($keepIds[0], false);
        $this->assertSame([(int)$user->userid], $affected);
        $this->assertSame(array_slice($keepIds, 1), User::find($user->userid)->department);
    }

    public function test_no_department_and_in_department_query_filters(): void
    {
        $uNone = $this->makeUser('none');
        $uDeptA = $this->makeUser('deptA');
        $uDeptAB = $this->makeUser('deptAB');

        $deptA = $this->makeDept('筛选部门A');
        $deptB = $this->makeDept('筛选部门B');

        UserDepartmentMember::addMember((int)$deptA->id, (int)$uDeptA->userid, false);
        UserDepartmentMember::setUserDepartments((int)$uDeptAB->userid, [(int)$deptA->id, (int)$deptB->id], false);

        $scopeIds = [(int)$uNone->userid, (int)$uDeptA->userid, (int)$uDeptAB->userid];

        // 默认部门（未加入任何部门）
        $noDeptUserids = User::whereIn('userid', $scopeIds)
            ->where(function ($q) {
                UserDepartmentMember::applyNoDepartmentFilter($q);
            })
            ->pluck('userid')
            ->map(fn($v) => (int)$v)
            ->all();
        $this->assertSame([(int)$uNone->userid], $noDeptUserids);

        // 指定部门 A
        $deptAUserids = User::whereIn('userid', $scopeIds)
            ->where(function ($q) use ($deptA) {
                UserDepartmentMember::applyInDepartmentsFilter($q, [(int)$deptA->id]);
            })
            ->orderBy('userid')
            ->pluck('userid')
            ->map(fn($v) => (int)$v)
            ->all();
        $this->assertSame([(int)$uDeptA->userid, (int)$uDeptAB->userid], $deptAUserids);

        // 组合筛选：默认部门 0 OR 部门 B
        $comboUserids = User::whereIn('userid', $scopeIds)
            ->where(function ($q) use ($deptB) {
                UserDepartmentMember::applyNoDepartmentFilter($q, 'users.userid', 'or');
                UserDepartmentMember::applyInDepartmentsFilter($q, [(int)$deptB->id], 'users.userid', 'or');
            })
            ->orderBy('userid')
            ->pluck('userid')
            ->map(fn($v) => (int)$v)
            ->all();
        $this->assertSame([(int)$uNone->userid, (int)$uDeptAB->userid], $comboUserids);
    }

    public function test_preload_users_eliminates_n_plus_one_queries(): void
    {
        $dept1 = $this->makeDept('批量部门一');
        $dept2 = $this->makeDept('批量部门二');

        $userids = [];
        for ($i = 0; $i < 10; $i++) {
            $u = $this->makeUser("batch{$i}");
            $userids[] = (int)$u->userid;
            if ($i % 2 === 0) {
                UserDepartmentMember::setUserDepartments((int)$u->userid, [(int)$dept1->id, (int)$dept2->id], false);
            } else {
                UserDepartmentMember::addMember((int)$dept1->id, (int)$u->userid, false);
            }
        }

        // 清空请求上下文模拟全新列表请求
        RequestContext::clean();

        DB::flushQueryLog();
        DB::enableQueryLog();

        $users = User::select(User::$basicField)->whereIn('userid', $userids)->orderBy('userid')->get();
        UserDepartmentMember::preloadUsers($users);
        $serialized = $users->toArray();

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        // 应仅有 2 条 SQL：1 条查 users，1 条批量查 user_department_members（无 N+1）
        $this->assertCount(2, $queries);
        $this->assertCount(10, $serialized);
        $this->assertSame([(int)$dept1->id, (int)$dept2->id], $serialized[0]['department']);
        $this->assertSame([(int)$dept1->id], $serialized[1]['department']);
    }

    public function test_contacts_department_tree_counts_accurately(): void
    {
        $before = ContactsDepartment::tree();

        $parent = $this->makeDept('通讯录父部');
        $child = $this->makeDept('通讯录子部', (int)$parent->id);

        $uParentOnly = $this->makeUser('c_p');
        $uChildOnly = $this->makeUser('c_c');
        $uBoth = $this->makeUser('c_b');
        $uNone = $this->makeUser('c_n');

        UserDepartmentMember::addMember((int)$parent->id, (int)$uParentOnly->userid, false);
        UserDepartmentMember::addMember((int)$child->id, (int)$uChildOnly->userid, false);
        UserDepartmentMember::setUserDepartments((int)$uBoth->userid, [(int)$parent->id, (int)$child->id], false);

        $after = ContactsDepartment::tree();

        $this->assertSame($before['total'] + 4, $after['total']);
        $this->assertSame($before['no_department_count'] + 1, $after['no_department_count']);

        $byId = collect($after['departments'])->keyBy('id');
        // 父部门直属 2 人（uParentOnly + uBoth），含下级去重 3 人
        $this->assertSame(2, $byId[$parent->id]['member_count']);
        $this->assertSame(3, $byId[$parent->id]['total_count']);
        // 子部门直属 2 人（uChildOnly + uBoth），含下级 2 人
        $this->assertSame(2, $byId[$child->id]['member_count']);
        $this->assertSame(2, $byId[$child->id]['total_count']);
    }

    public function test_write_invalidates_request_context_cache(): void
    {
        $user = $this->makeUser('cache');
        $dept = $this->makeDept('缓存失效部门');

        // 绑定一个模拟请求上下文，确保 RequestContext 保持同一 request_id
        $request = \Illuminate\Http\Request::create('/api/test', 'GET');
        app()->instance('request', $request);

        $this->assertSame([], UserDepartmentMember::getUserDepartmentIds((int)$user->userid));

        UserDepartmentMember::addMember((int)$dept->id, (int)$user->userid, false);
        $this->assertSame([(int)$dept->id], UserDepartmentMember::getUserDepartmentIds((int)$user->userid));

        UserDepartmentMember::removeMember((int)$dept->id, (int)$user->userid, false);
        $this->assertSame([], UserDepartmentMember::getUserDepartmentIds((int)$user->userid));
    }
}
