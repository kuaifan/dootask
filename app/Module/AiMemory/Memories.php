<?php

namespace App\Module\AiMemory;

use App\Exceptions\ApiException;
use App\Models\AiMemory;
use App\Models\User;

/**
 * AI 记下的用户偏好 / 事实：AI 在私聊里自动记，回复里的卡片可以直接删；只有本人能看，所有员工共用
 */
class Memories
{
    public const LIMIT = 100;
    public const CONTENT_MAX = 200;

    /**
     * 我的全部记忆，新的在前
     *
     * @return array<int, array{id: int, content: string, employee: array{userid: int, nickname: string}|null, created_at: string}>
     */
    public static function lists(int $userid): array
    {
        $rows = AiMemory::whereUserid($userid)->orderByDesc('id')->get();
        $nicknames = User::whereIn('userid', $rows->pluck('employee')->filter()->unique())->pluck('nickname', 'userid');
        return $rows->map(fn(AiMemory $row) => [
            'id' => $row->id,
            'content' => $row->content,
            'employee' => isset($nicknames[$row->employee]) ? ['userid' => $row->employee, 'nickname' => (string)$nicknames[$row->employee]] : null,
            'created_at' => $row->created_at?->format('Y-m-d H:i') ?? '',
        ])->all();
    }

    /**
     * 记一条；内容相同的不重复记，返回已有的那条
     */
    public static function add(int $userid, string $content, int $employee): AiMemory
    {
        $content = trim(preg_replace('/\s+/u', ' ', $content));
        if ($content === '') {
            throw new ApiException('请输入内容');
        }
        if (mb_strlen($content) > self::CONTENT_MAX) {
            throw new ApiException('内容不能超过' . self::CONTENT_MAX . '个字');
        }
        $exists = AiMemory::whereUserid($userid)->whereContent($content)->first();
        if ($exists) {
            return $exists;
        }
        if (AiMemory::whereUserid($userid)->count() >= self::LIMIT) {
            throw new ApiException('记忆已满' . self::LIMIT . '条，请先删除一些');
        }
        $memory = AiMemory::createInstance([
            'userid' => $userid,
            'content' => $content,
            'employee' => $employee,
        ]);
        $memory->save();
        return $memory;
    }

    public static function delete(int $userid, int $id): void
    {
        AiMemory::whereUserid($userid)->whereId($id)->delete();
    }

    public static function clear(int $userid): void
    {
        AiMemory::whereUserid($userid)->delete();
    }

    /**
     * 给 AI 的记忆：旧的在前，按记下的顺序读
     *
     * @return string[]
     */
    public static function forPrompt(int $userid): array
    {
        return AiMemory::whereUserid($userid)->orderBy('id')->pluck('content')->all();
    }
}
