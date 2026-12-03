<?php

namespace App\Module\AiMemory;

use Carbon\Carbon;

/**
 * 运行 payload 里的记忆和关注：只在只有本人看得到的地方带（员工私聊含浮窗、嵌入式生成、个人主动消息）
 * - memory 一定是数组（可空），插件据此判断能不能给「记住」工具；focus 什么都没设时不带
 */
class PromptContext
{
    /**
     * @return array{memory: string[], focus?: array}
     */
    public static function payload(int $userid): array
    {
        $context = ['memory' => Memories::forPrompt($userid)];
        $focus = Focus::forPrompt($userid, Carbon::now());
        if ($focus !== null) {
            $context['focus'] = $focus;
        }
        return $context;
    }
}
