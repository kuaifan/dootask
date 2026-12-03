<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * 删除没有名称的任务标签：修改任务时曾未校验标签名称，存进了空名称，网页标签选择因此报错
 */
class DeleteNamelessProjectTaskTags extends Migration
{
    public function up()
    {
        DB::table('project_task_tags')->whereNull('name')->orWhere('name', '')->delete();
    }

    public function down()
    {
        //
    }
}
