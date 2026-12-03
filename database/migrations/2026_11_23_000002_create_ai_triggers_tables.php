<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI 主动消息：成员改过的内置项和自定义项、每次到点的运行记录
 *
 * 内置项（晨间简报、下班收尾、周报草稿）不预先建行，成员改过开关才有；key = all 的一行表示暂停全部。
 */
class CreateAiTriggersTables extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('ai_triggers')) {
            Schema::create('ai_triggers', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->index()->comment('成员');
                $table->string('key', 30)->comment('morning_brief、day_wrap、weekly_draft、custom，all 表示全部');
                $table->tinyInteger('enabled')->default(1)->comment('是否开启');
                $table->string('title', 100)->default('')->comment('自定义项：名称');
                $table->text('prompt')->nullable()->comment('自定义项：要 AI 做什么');
                $table->string('schedule', 255)->default('')->comment('自定义项：周期 {repeat, days, time}');
                $table->timestamps();
            });
        }
        if (!Schema::hasTable('ai_trigger_runs')) {
            Schema::create('ai_trigger_runs', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->comment('成员');
                $table->string('key', 30)->comment('同 ai_triggers.key');
                $table->bigInteger('trigger_id')->default(0)->comment('自定义项 ID，内置项为 0');
                $table->dateTime('slot')->comment('到点时刻');
                $table->string('status', 20)->default('pending')->comment('pending、running、sent、empty、skipped、failed');
                $table->string('reason', 255)->default('')->comment('跳过、失败的原因');
                $table->tinyInteger('degraded')->default(0)->comment('AI 不可用时按固定模板发出');
                $table->string('run_id', 64)->default('')->comment('插件运行 ID');
                $table->bigInteger('msg_id')->default(0)->comment('发出的消息');
                $table->text('summary')->nullable()->comment('要点（仪表盘卡片用）');
                $table->text('usage')->nullable()->comment('用量');
                $table->timestamps();
                $table->unique(['userid', 'key', 'trigger_id', 'slot']);
                $table->index('created_at');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_trigger_runs');
        Schema::dropIfExists('ai_triggers');
    }
}
