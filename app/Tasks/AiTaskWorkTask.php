<?php

namespace App\Tasks;

use App\Module\AiTask\TaskWork;
use Carbon\Carbon;

/**
 * 交给 AI 员工的任务：每分钟对账超时没回调的运行
 */
class AiTaskWorkTask extends AbstractTask
{
    public function __construct()
    {
        parent::__construct();
    }

    public function start()
    {
        TaskWork::reconcile(Carbon::now());
    }

    public function end()
    {
    }
}
