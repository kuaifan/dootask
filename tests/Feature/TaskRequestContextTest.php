<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Module\Base;
use App\Services\RequestContext;
use App\Tasks\AbstractTask;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

/**
 * AbstractTask / RequestContext：Swoole Task Worker 为常驻进程，不走 HTTP 中间件；
 * 每次任务前后必须清理 RequestContext，避免 Base::setting() 等缓存滞留导致改完配置不生效。
 */
class TaskRequestContextTest extends TestCase
{
    use DatabaseTransactions;

    public function test_clean_clears_context_and_resets_request_id(): void
    {
        RequestContext::clean();
        RequestContext::set('probe', 'before');
        $firstId = RequestContext::getCurrentRequestId();

        $this->assertTrue(RequestContext::has('probe'));
        $this->assertSame('before', RequestContext::get('probe'));

        RequestContext::clean();

        $this->assertFalse(RequestContext::has('probe'));
        $this->assertNotSame($firstId, RequestContext::getCurrentRequestId());

        RequestContext::clean();
    }

    public function test_task_handle_reads_fresh_setting_across_runs_in_same_process(): void
    {
        $setName = 'task_ctx_test_' . uniqid();
        $row = Setting::createInstance([
            'name' => $setName,
            'setting' => ['model' => 'v1'],
        ]);
        $row->save();

        $observed = [];
        $makeTask = function () use ($setName, &$observed): AbstractTask {
            return new class($setName, $observed) extends AbstractTask {
                private string $setName;
                /** @var array<int, array<string, mixed>> */
                private array $observed;

                public function __construct(string $setName, array &$observed)
                {
                    parent::__construct();
                    $this->setName = $setName;
                    $this->observed = &$observed;
                }

                public function start()
                {
                    $this->observed[] = Base::setting($this->setName);
                }

                public function end()
                {
                }
            };
        };

        // 模拟同一 Task Worker 进程第一次执行任务，读取旧配置
        $makeTask()->handle();
        $this->assertSame(['model' => 'v1'], $observed[0] ?? null);
        $this->assertFalse(RequestContext::has('setting_' . $setName), '任务结束后应清理 RequestContext');

        // 模拟另一 HTTP Worker 进程修改数据库配置
        Setting::whereName($setName)->update([
            'setting' => Base::array2json(['model' => 'v2']),
        ]);

        // 同一进程再次执行任务，必须读到最新配置
        $makeTask()->handle();
        $this->assertSame(['model' => 'v2'], $observed[1] ?? null);
    }

    public function test_task_handle_cleans_context_even_when_start_throws(): void
    {
        $task = new class extends AbstractTask {
            public function __construct()
            {
                parent::__construct();
            }

            public function start()
            {
                RequestContext::set('leaked_flag', true);
                throw new \RuntimeException('boom');
            }

            public function end()
            {
            }
        };

        $task->handle();

        $this->assertFalse(RequestContext::has('leaked_flag'));
    }
}
