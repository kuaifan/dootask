<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 为文件内容历史表补充来源与修改摘要（区分人工编辑、AI 写入与 AI 回滚）
 */
class AddSourceAndSummaryToFileContentsTable extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('file_contents')) {
            return;
        }
        Schema::table('file_contents', function (Blueprint $table) {
            if (!Schema::hasColumn('file_contents', 'source')) {
                $table->string('source', 32)->default('user')->comment('来源：user/ai/ai_rollback');
            }
            if (!Schema::hasColumn('file_contents', 'summary')) {
                $table->string('summary', 255)->nullable()->comment('修改摘要');
            }
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('file_contents')) {
            return;
        }
        Schema::table('file_contents', function (Blueprint $table) {
            $drop = [];
            if (Schema::hasColumn('file_contents', 'summary')) {
                $drop[] = 'summary';
            }
            if (Schema::hasColumn('file_contents', 'source')) {
                $drop[] = 'source';
            }
            if (!empty($drop)) {
                $table->dropColumn($drop);
            }
        });
    }
}
