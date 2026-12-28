<?php

namespace App\Tasks;

use App\Module\Apps;

/**
 * 异步向 appstore 投递用户生命周期 Hook（user_onboard / user_offboard / user_update）。
 *
 * 继承 AbstractTask 以获得 TaskWorker 执行记录、异常捕获与 RequestContext 清理；
 * 仅持有纯标量与纯数组载荷快照，不序列化 Eloquent 模型实例，不编排业务。
 */
class AppUserHookTask extends AbstractTask
{
    private string $hookName;

    /** @var array<string, mixed> */
    private array $payload;

    /**
     * @param string $hookName Hook 动作: user_onboard, user_offboard, user_update
     * @param array<string, mixed> $payload Apps::buildUserHookPayload() 生成的纯数组载荷
     */
    public function __construct(string $hookName, array $payload)
    {
        parent::__construct(...func_get_args());
        $this->hookName = $hookName;
        $this->payload = $payload;
    }

    public function getHookName(): string
    {
        return $this->hookName;
    }

    /**
     * @return array<string, mixed>
     */
    public function getPayload(): array
    {
        return $this->payload;
    }

    public function start()
    {
        Apps::sendUserHookPayload($this->hookName, $this->payload);
    }

    public function end()
    {
    }
}
