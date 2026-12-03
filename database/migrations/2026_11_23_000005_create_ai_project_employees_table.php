<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * 项目里的员工（项目助理）
 *
 * - 一个项目最多放一个员工，保存的人是开启人，职责用开启人的身份运行
 * - 运行记录沿用 ai_trigger_runs，加 project_id（个人的为 0）
 * - 员工的工作范围加「能放进项目」，预设的项目助理默认可以
 * - 新任务补全改由项目里的员工负责，去掉项目的「AI 自动分析」开关
 */
class CreateAiProjectEmployeesTable extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('ai_project_employees')) {
            Schema::create('ai_project_employees', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('project_id')->unique()->comment('项目');
                $table->bigInteger('employee_userid')->comment('员工的机器人账号');
                $table->bigInteger('userid')->comment('开启人');
                $table->string('duties', 255)->default('')->comment('职责开关 {weekly_report, risk_check, task_complete, answer}');
                $table->timestamps();
            });
        }
        if (!Schema::hasColumn('ai_trigger_runs', 'project_id')) {
            Schema::table('ai_trigger_runs', function (Blueprint $table) {
                $table->bigInteger('project_id')->default(0)->after('userid')->comment('项目职责的项目，个人的为 0');
                $table->dropUnique(['userid', 'key', 'trigger_id', 'slot']);
                $table->unique(['project_id', 'userid', 'key', 'trigger_id', 'slot'], 'ai_trigger_runs_slot_unique');
            });
        }
        foreach (DB::table('ai_employees')->where('preset', 'project')->get(['id', 'scope']) as $row) {
            $scope = json_decode((string)$row->scope, true) ?: [];
            if (!array_key_exists('project', $scope)) {
                $scope['project'] = true;
                DB::table('ai_employees')->where('id', $row->id)->update(['scope' => json_encode($scope, JSON_UNESCAPED_UNICODE)]);
            }
        }
        if (Schema::hasColumn('projects', 'ai_auto_analyze')) {
            Schema::table('projects', function (Blueprint $table) {
                $table->dropColumn('ai_auto_analyze');
            });
        }
    }

    public function down(): void
    {
        if (!Schema::hasColumn('projects', 'ai_auto_analyze')) {
            Schema::table('projects', function (Blueprint $table) {
                $table->string('ai_auto_analyze', 20)->default('open')->after('archive_days');
            });
        }
        if (Schema::hasColumn('ai_trigger_runs', 'project_id')) {
            DB::table('ai_trigger_runs')->where('project_id', '>', 0)->delete();
            Schema::table('ai_trigger_runs', function (Blueprint $table) {
                $table->dropUnique('ai_trigger_runs_slot_unique');
                $table->unique(['userid', 'key', 'trigger_id', 'slot']);
                $table->dropColumn('project_id');
            });
        }
        Schema::dropIfExists('ai_project_employees');
    }
}
