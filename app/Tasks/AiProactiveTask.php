<?php

namespace App\Tasks;

use App\Module\AiProactive\Dispatcher;
use Carbon\Carbon;
use Hhxsv5\LaravelS\Swoole\Task\Task;

/**
 * AI 主动消息：每分钟写入到点记录、对账，再逐条投递
 */
class AiProactiveTask extends AbstractTask
{
    public function __construct()
    {
        parent::__construct();
    }

    public function start()
    {
        foreach (Dispatcher::tick(Carbon::now()) as $id) {
            Task::deliver(new AiProactiveRunTask($id));
        }
    }

    public function end()
    {
    }
}
