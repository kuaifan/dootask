<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI 关注与记忆：AI 记下的用户偏好 / 事实，用户的重点项目、重点的人、本周目标；只有本人能看，所有员工共用
 */
class CreateAiMemoryTables extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('ai_memories')) {
            Schema::create('ai_memories', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->index()->comment('成员');
                $table->string('content', 255)->default('')->comment('记住的内容');
                $table->bigInteger('employee')->default(0)->comment('记下的员工（机器人 userid）');
                $table->timestamps();
            });
        }
        if (!Schema::hasTable('ai_focus')) {
            Schema::create('ai_focus', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->unique()->comment('成员');
                $table->text('projects')->nullable()->comment('重点项目 ID');
                $table->text('users')->nullable()->comment('重点的人 userid');
                $table->text('goals')->nullable()->comment('本周目标');
                $table->date('goals_week')->nullable()->comment('本周目标所属那周的周一');
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_memories');
        Schema::dropIfExists('ai_focus');
    }
}
