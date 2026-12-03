<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI 主动消息「跟进我派出的事」：成员点了「不用管」的任务，之后不再跟进
 */
class CreateAiFollowupIgnoresTable extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('ai_followup_ignores')) {
            Schema::create('ai_followup_ignores', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->comment('成员');
                $table->bigInteger('task_id')->comment('不再跟进的任务');
                $table->timestamps();
                $table->unique(['userid', 'task_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_followup_ignores');
    }
}
