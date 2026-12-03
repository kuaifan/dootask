<?php

namespace App\Models;

/**
 * AI 助手会话（对话助手 chat / 嵌入式生成 compose）
 *
 * @property int $id
 * @property int $userid
 * @property string $kind
 * @property string $scope
 * @property string $scope_ref
 * @property string $title
 * @property \Carbon\Carbon|null $last_message_at
 * @property int $message_count
 * @property \Carbon\Carbon $created_at
 * @property \Carbon\Carbon $updated_at
 * @mixin \Eloquent
 */
class AiConversation extends AbstractModel
{
    protected $table = 'ai_conversations';

    protected $casts = [
        'last_message_at' => 'datetime',
    ];

    public function toClient(): array
    {
        return [
            'id' => $this->id,
            'kind' => $this->kind,
            'scope' => $this->scope,
            'scope_ref' => $this->scope_ref,
            'title' => $this->title,
            'message_count' => $this->message_count,
            'last_message_at' => $this->last_message_at?->toDateTimeString(),
            'created_at' => $this->created_at?->toDateTimeString(),
        ];
    }
}
