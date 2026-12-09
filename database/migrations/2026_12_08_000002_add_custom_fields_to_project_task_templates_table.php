<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('project_task_templates', 'custom_fields')) {
            Schema::table('project_task_templates', function (Blueprint $table) {
                $table->json('custom_fields')->nullable()->comment('自定义字段预设值')->after('content');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('project_task_templates', 'custom_fields')) {
            Schema::table('project_task_templates', function (Blueprint $table) {
                $table->dropColumn('custom_fields');
            });
        }
    }
};
