<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * 新建 user_department_members 部门成员关系表，
     * 从 users.department、user_departments.owner_userid 与 user_department_owners 幂等回填，
     * 完成后删除已废弃的 users.department 逗号分隔字段。
     */
    public function up(): void
    {
        if (!Schema::hasTable('user_department_members')) {
            Schema::create('user_department_members', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->unsignedBigInteger('department_id')->comment('部门ID');
                $table->unsignedBigInteger('userid')->comment('用户ID');
                $table->timestamp('created_at')->useCurrent();
                $table->unique(['department_id', 'userid'], 'uniq_dept_user');
                $table->index(['userid', 'department_id'], 'idx_user_dept');
            });
        }

        $prefix = DB::getTablePrefix();

        // 1. 回填历史 users.department 中的有效成员关系（过滤已删部门与脏格式）
        if (Schema::hasColumn('users', 'department')) {
            $validDeptMap = DB::table('user_departments')
                ->pluck('id')
                ->mapWithKeys(fn($id) => [(int)$id => true])
                ->all();

            if (!empty($validDeptMap)) {
                $batch = [];
                DB::table('users')
                    ->select(['userid', 'department'])
                    ->whereNotNull('department')
                    ->where('department', '!=', '')
                    ->orderBy('userid')
                    ->chunk(500, function ($rows) use ($validDeptMap, &$batch) {
                        foreach ($rows as $row) {
                            $userid = (int)$row->userid;
                            if ($userid <= 0) {
                                continue;
                            }
                            $parts = preg_split('/[^0-9]+/', (string)$row->department, -1, PREG_SPLIT_NO_EMPTY);
                            if (!$parts) {
                                continue;
                            }
                            $seen = [];
                            foreach ($parts as $part) {
                                $deptId = (int)$part;
                                if ($deptId > 0 && isset($validDeptMap[$deptId]) && !isset($seen[$deptId])) {
                                    $seen[$deptId] = true;
                                    $batch[] = [
                                        'department_id' => $deptId,
                                        'userid' => $userid,
                                    ];
                                    if (count($batch) >= 1000) {
                                        DB::table('user_department_members')->insertOrIgnore($batch);
                                        $batch = [];
                                    }
                                }
                            }
                        }
                    });
                if (!empty($batch)) {
                    DB::table('user_department_members')->insertOrIgnore($batch);
                }
            }
        }

        // 2. 兜底回填部门正负责人（与“负责人必为部门成员”保持一致）
        if (Schema::hasTable('user_departments')) {
            DB::statement("
                INSERT IGNORE INTO {$prefix}user_department_members (department_id, userid)
                SELECT ud.id, ud.owner_userid
                FROM {$prefix}user_departments ud
                INNER JOIN {$prefix}users u ON u.userid = ud.owner_userid
                WHERE ud.owner_userid > 0
            ");
        }

        // 3. 兜底回填部门管理员（与“部门管理员必为部门成员”保持一致）
        if (Schema::hasTable('user_department_owners')) {
            DB::statement("
                INSERT IGNORE INTO {$prefix}user_department_members (department_id, userid)
                SELECT udo.department_id, udo.userid
                FROM {$prefix}user_department_owners udo
                INNER JOIN {$prefix}user_departments ud ON ud.id = udo.department_id
                INNER JOIN {$prefix}users u ON u.userid = udo.userid
            ");
        }

        // 4. 删除已废弃的 users.department 列
        if (Schema::hasColumn('users', 'department')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('department');
            });
        }
    }

    /**
     * 回滚：恢复 users.department 并从 user_department_members 回填，最后删除关系表。
     */
    public function down(): void
    {
        if (!Schema::hasColumn('users', 'department')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('department', 255)->nullable()->default('')->after('identity')->comment('所属部门');
            });
        }

        if (Schema::hasTable('user_department_members')) {
            $grouped = [];
            DB::table('user_department_members')
                ->select(['userid', 'department_id'])
                ->orderBy('userid')
                ->orderBy('department_id')
                ->chunk(2000, function ($rows) use (&$grouped) {
                    foreach ($rows as $row) {
                        $grouped[(int)$row->userid][] = (int)$row->department_id;
                    }
                });

            foreach ($grouped as $userid => $deptIds) {
                // 避免超长写回 varchar(255) 报错，按完整 ID 截断至 <= 255 字节
                $value = ',';
                foreach ($deptIds as $deptId) {
                    $candidate = $value . $deptId . ',';
                    if (strlen($candidate) > 255) {
                        break;
                    }
                    $value = $candidate;
                }
                if ($value === ',') {
                    $value = '';
                }
                DB::table('users')->where('userid', $userid)->update(['department' => $value]);
            }

            Schema::dropIfExists('user_department_members');
        }
    }
};
