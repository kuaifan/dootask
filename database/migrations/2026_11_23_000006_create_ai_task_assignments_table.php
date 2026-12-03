<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 交给员工的任务
 *
 * - 一个任务同时只交给一个员工；员工显示在「协助人员」一栏，但不写进 project_task_users
 * - 用指派人的身份运行，产出存成任务附件，由负责人或指派人审阅；通过或收回即删除
 */
class CreateAiTaskAssignmentsTable extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('ai_task_assignments')) {
            return;
        }
        Schema::create('ai_task_assignments', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->bigInteger('task_id')->unique()->comment('任务');
            $table->bigInteger('project_id')->index()->comment('项目');
            $table->bigInteger('employee_userid')->comment('员工的机器人账号');
            $table->bigInteger('userid')->comment('指派人');
            $table->string('status', 20)->default('working')->index()->comment('working 干活中 | review 待审阅 | help 需要帮助 | failed 没做成');
            $table->integer('round')->default(1)->comment('第几轮（再改改、重试各加一轮）');
            $table->string('run_id', 64)->default('')->comment('当前一轮的运行');
            $table->bigInteger('question_msg_id')->default(0)->comment('需要帮助时的提问消息');
            $table->string('error', 255)->default('')->comment('没做成的原因');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_task_assignments');
    }
}
