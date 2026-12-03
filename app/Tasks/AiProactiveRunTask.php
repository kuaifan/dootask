<?php

namespace App\Tasks;

use App\Module\AiProactive\Dispatcher;

/**
 * AI 主动消息：跑一条到点记录
 */
class AiProactiveRunTask extends AbstractTask
{
    protected int $id;

    public function __construct(int $id)
    {
        parent::__construct($id);
        $this->id = $id;
    }

    public function start()
    {
        Dispatcher::run($this->id);
    }

    public function end()
    {
    }
}
