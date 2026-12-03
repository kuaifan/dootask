<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI 用量按天汇总（用量页用），以及员工每人上限的例外名单
 */
class CreateAiUsageDailyTable extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('ai_usage_daily')) {
            Schema::create('ai_usage_daily', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->date('date')->comment('日期');
                $table->string('feature', 20)->comment('功能：private、floater、group、proactive、compose、invoke、translate、title、transcribe、background');
                $table->bigInteger('employee_userid')->default(0)->comment('员工的机器人账号，后台功能为 0');
                $table->bigInteger('userid')->default(0)->comment('成员，取不到时为 0');
                $table->integer('runs')->default(0)->comment('运行次数');
                $table->bigInteger('tokens')->default(0)->comment('token 数');
                $table->integer('limited')->default(0)->comment('被每人上限拦下的次数');
                $table->timestamps();
                $table->unique(['date', 'feature', 'employee_userid', 'userid'], 'ai_usage_daily_unique');
            });
        }
        if (!Schema::hasColumn('ai_employees', 'run_limit_rules')) {
            Schema::table('ai_employees', function (Blueprint $table) {
                $table->text('run_limit_rules')->nullable()->after('run_limit')->comment('上限例外 [{departments, userids, limit}]，limit 为 0 表示不限');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_usage_daily');
        if (Schema::hasColumn('ai_employees', 'run_limit_rules')) {
            Schema::table('ai_employees', function (Blueprint $table) {
                $table->dropColumn('run_limit_rules');
            });
        }
    }
}
