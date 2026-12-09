<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('project_fields', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('project_id')->default(0)->comment('0=全局字段，>0=项目专属字段');
            $table->string('name', 64)->comment('字段名称');
            $table->string('type', 32)->comment('字段类型');
            $table->string('description', 255)->nullable()->comment('字段说明');
            $table->json('config')->nullable()->comment('类型配置(选项/精度/单位/范围等)');
            $table->json('default_value')->nullable()->comment('默认值');
            $table->unsignedTinyInteger('is_required')->default(0)->comment('是否必填');
            $table->unsignedTinyInteger('show_in_card')->default(0)->comment('看板卡片展示');
            $table->unsignedTinyInteger('show_in_table')->default(1)->comment('表格视图展示');
            $table->integer('sort')->default(0)->comment('排序(ASC)');
            $table->unsignedInteger('userid')->default(0)->comment('创建人');
            $table->timestamps();
            $table->softDeletes();

            $table->index(['project_id', 'deleted_at', 'sort'], 'idx_project_deleted_sort');
        });

        Schema::create('project_field_settings', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('project_id');
            $table->unsignedBigInteger('field_id');
            $table->unsignedTinyInteger('enabled')->default(1)->comment('1=启用 0=弃用');
            $table->unsignedInteger('updated_userid')->default(0);
            $table->timestamps();

            $table->unique(['project_id', 'field_id'], 'uniq_project_field');
            $table->index(['field_id', 'enabled'], 'idx_field_enabled');
        });

        Schema::create('project_task_field_values', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('project_id')->comment('冗余项目ID，跨项目移动时同步更新');
            $table->unsignedInteger('task_id');
            $table->unsignedBigInteger('field_id');
            $table->json('value_json')->nullable()->comment('规范化值');
            $table->string('value_text', 500)->nullable()->comment('文本/URL/单选option_id索引列');
            $table->decimal('value_number', 18, 4)->nullable()->comment('数字索引列');
            $table->dateTime('value_datetime')->nullable()->comment('日期索引列');
            $table->unsignedInteger('updated_userid')->default(0);
            $table->timestamps();

            $table->unique(['task_id', 'field_id'], 'uniq_task_field');
            $table->index(['project_id', 'field_id'], 'idx_project_field');
            $table->index(['project_id', 'field_id', 'value_number'], 'idx_project_field_num');
            $table->index(['project_id', 'field_id', 'value_datetime'], 'idx_project_field_dt');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_task_field_values');
        Schema::dropIfExists('project_field_settings');
        Schema::dropIfExists('project_fields');
    }
};
